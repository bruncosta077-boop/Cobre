'use strict';
window.CobreExclusive = (() => {
  let output = null, outputDevice, requestedRate, node = null, connectedMaster, streaming, failure = '';
  let pending = 0, queue = Promise.resolve(), outputs = [];
  const loadedContexts = new WeakSet();
  const selections = new Map();
  const alternateRate = new Map([
    [44100, 48000], [48000, 44100], [88200, 96000], [96000, 88200],
    [176400, 192000], [192000, 176400], [352800, 384000], [384000, 352800],
  ]);
  const enabled = () => localStorage.exclusive === '1';
  const followsTrack = () => localStorage.exclusiveRateMode !== 'fixed';
  const choice = () => localStorage.exclusiveDevice || 'default';
  const targetRate = rate => followsTrack() && Number.isInteger(rate) && rate >= 8000 && rate <= 384000
    ? rate : sharedSampleRate;
  let label = enabled() ? 'Exclusivo será ativado ao tocar' : 'Saída compartilhada';

  function html() {
    const selected = choice();
    return '<label class="net"><input id="wasapi-enabled" type="checkbox"' + (enabled() ? ' checked' : '') +
      (pending ? ' disabled' : '') + '> WASAPI exclusivo</label>' +
      '<p id="wasapi-status" class="mu" role="status">' + esc(label) + '</p>' +
      '<label for="wasapi-device" class="mu">Dispositivo exclusivo</label><select id="wasapi-device"' + (pending ? ' disabled' : '') + '>' +
      [{ id: 'default', name: 'Padrão do Windows' }, ...outputs].map(item =>
        '<option value="' + esc(item.id) + '"' + (item.id === selected ? ' selected' : '') + '>' + esc(item.name) + '</option>').join('') +
      '</select><label for="wasapi-rate" class="mu">Taxa no modo exclusivo</label><select id="wasapi-rate"' + (pending ? ' disabled' : '') + '>' +
      '<option value="track"' + (followsTrack() ? ' selected' : '') + '>Acompanhar a faixa</option>' +
      '<option value="fixed"' + (!followsTrack() ? ' selected' : '') + '>Fixa · ' + signalRate(sharedSampleRate) + '</option></select>' +
      '<p class="mu">Reserva esta saída para o Cobre. Volume, equalizador e efeitos continuam aplicados.</p>';
  }
  function refreshMenu() {
    $('#outb').title = output || pending ? label : 'Saída: ' + ($('#out').selectedOptions[0]?.textContent || 'padrão');
    const toggle = $('#wasapi-enabled');
    if (!toggle) return;
    toggle.checked = enabled();
    toggle.disabled = pending > 0;
    $('#wasapi-device').disabled = pending > 0;
    $('#wasapi-rate').disabled = pending > 0;
    $('#wasapi-status').textContent = label;
  }
  function enqueue(operation) {
    pending++;
    refreshMenu();
    const next = queue.then(operation).finally(() => { pending--; refreshMenu(); });
    queue = next.catch(() => {});
    return next;
  }
  function disconnect() {
    if (!node) return;
    try { connectedMaster.disconnect(node); node.disconnect(); node.port.close(); } catch {}
    node = null; connectedMaster = null; streaming = undefined;
  }
  function refreshTransport() {
    if (!node) return;
    const shouldStream = decks.some(({ el }) => !el.paused && !el.ended) || (vz === 'vinyl' && fx.vn.on);
    if (streaming !== shouldStream) { streaming = shouldStream; node.port.postMessage(streaming); }
  }
  async function shared() {
    output = null; outputDevice = null;
    disconnect();
    await api.ipc.invoke('exclusive:stop');
    replaceAudioContext(sharedSampleRate);
    await ctx.setSinkId($('#out').value || '');
    label = 'Saída compartilhada';
  }
  function describe(requested) {
    requestedRate = requested;
    const base = 'WASAPI exclusivo · ' + signalRate(output.rate) + ' · ' + output.bits + ' bit' +
      (output.floating ? ' float' : ' PCM');
    const nextLabel = output.rate === requested ? base : base + ' · ' + signalRate(requested) + ' indisponível nesta saída';
    if (label !== nextLabel) { label = nextLabel; refreshMenu(); }
  }
  function needs(rate) {
    const requested = targetRate(rate), device = choice();
    const expected = (followsTrack() && selections.get(device)?.fallback.get(requested)) || requested;
    return enabled() && (pending > 0 || outputDevice !== device || output?.rate !== expected);
  }
  async function selectOutput(rate) {
    const requested = targetRate(rate), device = choice();
    if (!selections.has(device)) selections.set(device, { refused: new Set(), fallback: new Map() });
    const { refused, fallback } = selections.get(device);
    const expected = (followsTrack() && fallback.get(requested)) || requested;
    const previousRate = outputDevice === device ? output?.rate : null;
    if (previousRate === expected) {
      describe(requested);
      return true;
    }
    label = 'Abrindo saída exclusiva · ' + signalRate(requested) + '…';
    refreshMenu();
    failure = '';
    disconnect(); output = null;
    try {
      if (ctx.sinkId?.type !== 'none') await ctx.setSinkId({ type: 'none' });
      let result;
      const candidates = [...new Set([expected, requested, alternateRate.get(requested), previousRate, sharedSampleRate, 48000, 44100])];
      for (const candidate of candidates) {
        if (!candidate || refused.has(candidate)) continue;
        if (candidate !== requested && !followsTrack()) break;
        result = await api.ipc.invoke('exclusive:start', { rate: candidate, device });
        if (result.ok) break;
        if (result.code !== 'unsupported_rate') break;
        refused.add(candidate);
      }
      if (!result?.ok || failure) throw Error(failure || result?.error || 'Nenhuma taxa compatível com esta saída.');
      replaceAudioContext(result.data.rate);
      if (!loadedContexts.has(ctx)) {
        await ctx.audioWorklet.addModule('cobre://app/exclusive-worklet.js');
        loadedContexts.add(ctx);
      }
      if (failure) throw Error(failure);
      const worklet = new AudioWorkletNode(ctx, 'cobre-exclusive-output', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
        channelCount: 2, channelCountMode: 'explicit',
      });
      node = worklet; connectedMaster = master;
      worklet.port.onmessage = event => {
        if (node === worklet && output && streaming) api.ipc.send('exclusive:pcm', event.data);
      };
      worklet.onprocessorerror = () => {
        if (node === worklet) void configure(false, 'O processamento exclusivo foi interrompido.');
      };
      master.connect(worklet); worklet.connect(ctx.destination);
      output = result.data; outputDevice = device;
      if (output.rate !== requested) fallback.set(requested, output.rate);
      refreshTransport();
      describe(requested);
      return true;
    } catch (error) {
      localStorage.exclusive = '0';
      try { await shared(); }
      catch { label = 'Saída indisponível · selecione outro dispositivo'; }
      toast(error.message || 'O dispositivo não aceitou o modo exclusivo.');
      return false;
    }
  }
  function prepare(rate, current) {
    return enqueue(() => current() && enabled() && selectOutput(rate));
  }
  function configure(enable, message = '') {
    const resume = pauseForOutputChange();
    localStorage.exclusive = enable ? '1' : '0';
    return enqueue(async () => {
      if (enable && enabled()) return selectOutput(trackPcmRate(cur(), convertedAudio));
      if (enable) return false;
      label = 'Liberando dispositivo…'; refreshMenu();
      try {
        await shared();
        if (message) toast(message);
        return true;
      } catch {
        label = 'Saída indisponível · selecione outro dispositivo';
        toast(label);
        return false;
      }
    }).finally(resume);
  }
  api.ipc.on('exclusive:error', message => {
    failure = message;
    if (output) void configure(false, message);
  });
  document.addEventListener('change', event => {
    if (event.target.id === 'wasapi-enabled') void configure(event.target.checked);
    if (event.target.id === 'wasapi-device') {
      localStorage.exclusiveDevice = event.target.value;
      if (enabled()) void configure(true);
    }
    if (event.target.id === 'wasapi-rate') {
      localStorage.exclusiveRateMode = event.target.value;
      if (enabled()) void configure(true);
    }
  });
  document.addEventListener('click', event => {
    if (event.target.closest('[data-exclusive-open]')) $('#outb').click();
  });
  function refreshDevices() {
    api.ipc.invoke('exclusive:list').then(result => { if (result.ok) outputs = result.devices; }).catch(() => {});
  }
  navigator.mediaDevices.addEventListener('devicechange', () => { selections.clear(); refreshDevices(); });
  for (const event of ['play', 'pause', 'ended']) {
    const bind = el => el.addEventListener(event, refreshTransport);
    deckHooks.add(bind);
    decks.forEach(({ el }) => bind(el));
  }
  refreshDevices();
  function sharedSelected() { if (!output) { label = 'Saída compartilhada'; refreshMenu(); } }
  function showRate(rate) { if (output) describe(targetRate(rate)); }
  return { html, configure, prepare, needs, showRate, sharedSelected, refreshTransport, get active() { return !!output; },
    get routing() { return !!output || pending > 0; }, get enabled() { return enabled(); },
    get status() { return label; }, get output() { return output; },
    get automatic() { return followsTrack(); }, get usingFallback() { return !!output && output.rate !== requestedRate; } };
})();
