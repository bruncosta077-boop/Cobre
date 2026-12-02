'use strict';
window.CobreExclusive = (() => {
  let active = false, busy = false, node = null, moduleLoaded = false, output = null;
  let outputs = [], label = localStorage.exclusive === '1' ? 'Exclusivo será ativado ao tocar' : 'Saída compartilhada', failure = '';
  function html() {
    const selected = localStorage.exclusiveDevice || 'default';
    return '<label class="net"><input id="wasapi-enabled" type="checkbox"' + (active || localStorage.exclusive === '1' ? ' checked' : '') +
      (busy ? ' disabled' : '') + '> WASAPI exclusivo</label>' +
      '<p id="wasapi-status" class="mu" role="status">' + esc(label) + '</p>' +
      '<label for="wasapi-device" class="mu">Dispositivo exclusivo</label><select id="wasapi-device"' + (busy ? ' disabled' : '') + '>' +
      [{ id: 'default', name: 'Padrão do Windows' }, ...outputs].map(item =>
        '<option value="' + esc(item.id) + '"' + (item.id === selected ? ' selected' : '') + '>' + esc(item.name) + '</option>').join('') +
      '</select><p class="mu">Reserva esta saída para o Cobre enquanto ligado. Volume, equalizador e efeitos do Cobre continuam aplicados.</p>';
  }
  function refreshMenu() {
    $('#outb').title = active ? label : 'Saída: ' + ($('#out').selectedOptions[0]?.textContent || 'padrão');
    if ($('#wasapi-enabled')) {
      $('#wasapi-enabled').checked = active || localStorage.exclusive === '1';
      $('#wasapi-enabled').disabled = busy;
      $('#wasapi-device').disabled = busy;
      $('#wasapi-status').textContent = label;
    }
  }
  function disconnect() {
    if (!node) return;
    try { master.disconnect(node); node.disconnect(); node.port.close(); } catch {}
    node = null;
  }
  async function shared() {
    active = false;
    output = null;
    disconnect();
    await api.ipc.invoke('exclusive:stop');
    await ctx.setSinkId($('#out').value || '');
  }
  async function configure(enable, message = '') {
    if (busy) return false;
    busy = true; failure = '';
    label = enable ? 'Abrindo saída exclusiva…' : 'Liberando dispositivo…';
    refreshMenu();
    try {
      if (!enable) {
        await shared();
        localStorage.exclusive = '0';
        label = 'Saída compartilhada';
        if (message) toast(message);
        return true;
      }
      if (!moduleLoaded) {
        await ctx.audioWorklet.addModule('cobre://app/exclusive-worklet.js');
        moduleLoaded = true;
      }
      await ctx.setSinkId({ type: 'none' });
      const result = await api.ipc.invoke('exclusive:start', {
        rate: ctx.sampleRate, device: localStorage.exclusiveDevice || 'default',
      });
      if (!result.ok || failure) throw Error(failure || result.error || 'Não consegui abrir a saída exclusiva.');
      node = new AudioWorkletNode(ctx, 'cobre-exclusive-output', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
        channelCount: 2, channelCountMode: 'explicit',
      });
      node.port.onmessage = event => { if (active && !busy) api.ipc.send('exclusive:pcm', event.data); };
      node.onprocessorerror = () => { void configure(false, 'O processamento foi interrompido. A saída compartilhada foi recuperada.'); };
      master.connect(node); node.connect(ctx.destination);
      active = true;
      output = result.data;
      localStorage.exclusive = '1';
      label = 'WASAPI exclusivo · ' + result.data.rate / 1000 + ' kHz · ' + result.data.bits + ' bit' +
        (result.data.floating ? ' float' : ' PCM');
      return true;
    } catch (error) {
      let restored = true;
      try { await shared(); } catch { restored = false; }
      localStorage.exclusive = '0';
      label = restored ? 'Saída compartilhada' : 'Saída indisponível · selecione outro dispositivo';
      toast(error.message || 'O dispositivo não aceitou o modo exclusivo.');
      return false;
    } finally { busy = false; refreshMenu(); }
  }
  api.ipc.on('exclusive:error', message => {
    failure = message;
    if (active && !busy) void configure(false, message);
  });
  document.addEventListener('change', async event => {
    if (event.target.id === 'wasapi-enabled') void configure(event.target.checked);
    if (event.target.id === 'wasapi-device') {
      localStorage.exclusiveDevice = event.target.value;
      if (active && !busy) { await configure(false); await configure(true); }
    }
  });
  document.addEventListener('click', event => {
    if (event.target.closest('[data-exclusive-open]')) $('#outb').click();
  });
  decks.forEach(deck => deck.el.addEventListener('play', () => {
    if (localStorage.exclusive === '1' && !active && !busy) void configure(true);
  }));
  api.ipc.invoke('exclusive:list').then(result => { if (result.ok) outputs = result.devices; }).catch(() => {});
  function sharedSelected() { if (!active) { label = 'Saída compartilhada'; refreshMenu(); } }
  return { html, configure, sharedSelected, get active() { return active; }, get status() { return label; },
    get output() { return output; } };
})();

