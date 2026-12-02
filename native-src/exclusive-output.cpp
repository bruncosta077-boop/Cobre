#define INITGUID
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <functiondiscoverykeys_devpkey.h>
#include <avrt.h>
#include <io.h>
#include <fcntl.h>
#include <iostream>
#include <vector>
#include <mutex>
#include <memory>
#include <thread>
#include <atomic>
#include <cmath>
#include <algorithm>
#include <stdexcept>
#include <string>

template<class T> struct Com {
    T* p = nullptr;
    ~Com() { if (p) p->Release(); }
    T** address() { return &p; }
    T* operator->() { return p; }
    void reset() { if (p) p->Release(); p = nullptr; }
};
void check(HRESULT hr) {
    if (FAILED(hr)) {
        char value[32]; snprintf(value, sizeof(value), "WASAPI 0x%08lX", (unsigned long)hr);
        throw std::runtime_error(value);
    }
}
std::string json(const wchar_t* text) {
    int n = WideCharToMultiByte(CP_UTF8, 0, text, -1, nullptr, 0, nullptr, nullptr);
    std::string utf8(n, '\0');
    WideCharToMultiByte(CP_UTF8, 0, text, -1, utf8.data(), n, nullptr, nullptr);
    std::string out = "\"";
    for (int i = 0; i < n - 1; i++) {
        unsigned char c = utf8[i];
        if (c == '"' || c == '\\') out += '\\';
        if (c >= 32) out += c;
    }
    return out + "\"";
}
std::string deviceName(IMMDevice* device) {
    Com<IPropertyStore> props;
    PROPVARIANT name;
    PropVariantInit(&name);
    HRESULT status = device->OpenPropertyStore(STGM_READ, props.address());
    if (SUCCEEDED(status)) status = props->GetValue(PKEY_Device_FriendlyName, &name);
    std::string result = json(SUCCEEDED(status) && name.vt == VT_LPWSTR && name.pwszVal ? name.pwszVal : L"Saida de audio");
    PropVariantClear(&name);
    return result;
}
int wmain(int argc, wchar_t** argv) {
    try {
        check(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED));
        Com<IMMDeviceEnumerator> devices;
        check(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
            __uuidof(IMMDeviceEnumerator), (void**)devices.address()));
        if (argc == 2 && std::wstring(argv[1]) == L"--list") {
            Com<IMMDeviceCollection> list;
            check(devices->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, list.address()));
            UINT count = 0; check(list->GetCount(&count));
            std::cout << "[";
            for (UINT i = 0; i < count; i++) {
                Com<IMMDevice> device;
                check(list->Item(i, device.address()));
                LPWSTR id = nullptr; check(device->GetId(&id));
                if (i) std::cout << ",";
                std::cout << "{\"id\":" << json(id) << ",\"name\":" << deviceName(device.p) << "}";
                CoTaskMemFree(id);
            }
            std::cout << "]" << std::endl;
            return 0;
        }
        if (argc != 3) throw std::runtime_error("Argumentos invalidos");
        int rate = std::stoi(argv[1]);
        if (rate < 8000 || rate > 384000) throw std::runtime_error("Taxa invalida");
        Com<IMMDevice> device;
        if (std::wstring(argv[2]) == L"default")
            check(devices->GetDefaultAudioEndpoint(eRender, eMultimedia, device.address()));
        else check(devices->GetDevice(argv[2], device.address()));
        Com<IAudioClient> client;
        check(device->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, (void**)client.address()));
        WAVEFORMATEXTENSIBLE format{};
        format.Format.wFormatTag = WAVE_FORMAT_EXTENSIBLE;
        format.Format.nChannels = 2;
        format.Format.nSamplesPerSec = rate;
        format.Format.cbSize = 22;
        format.dwChannelMask = 3;
        bool floating = false, supported = false;
        for (int bits : {0, 24, 32, 16}) {
            floating = bits == 0;
            format.Format.wBitsPerSample = floating ? 32 : bits;
            format.Samples.wValidBitsPerSample = format.Format.wBitsPerSample;
            format.Format.nBlockAlign = 2 * (format.Format.wBitsPerSample / 8);
            format.Format.nAvgBytesPerSec = rate * format.Format.nBlockAlign;
            format.SubFormat = {floating ? 3UL : 1UL, 0, 0x0010, {0x80,0,0,0xaa,0,0x38,0x9b,0x71}};
            if (client->IsFormatSupported(AUDCLNT_SHAREMODE_EXCLUSIVE, &format.Format, nullptr) == S_OK) {
                supported = true; break;
            }
        }
        if (!supported) throw std::runtime_error("Formato exclusivo indisponivel nesta taxa");
        REFERENCE_TIME normal, minimum;
        check(client->GetDevicePeriod(&normal, &minimum));
        check(client->Initialize(AUDCLNT_SHAREMODE_EXCLUSIVE, 0,
            std::max<REFERENCE_TIME>(1000000, minimum * 4), minimum, &format.Format, nullptr));
        Com<IAudioRenderClient> render;
        check(client->GetService(__uuidof(IAudioRenderClient), (void**)render.address()));
        UINT32 frames = 0; check(client->GetBufferSize(&frames));
        struct Queue {
            std::vector<float> ring;
            size_t read = 0, write = 0, queued = 0, capacity;
            std::mutex lock;
            std::atomic<bool> eof{false};
            explicit Queue(int rate): ring(rate * 4), capacity(ring.size() / 2) {}
        };
        auto queue = std::make_shared<Queue>(rate);
        _setmode(_fileno(stdin), _O_BINARY);
        std::thread input([queue] {
            float block[2048];
            size_t count;
            while ((count = fread(block, sizeof(float) * 2, 1024, stdin)) > 0) {
                std::lock_guard<std::mutex> hold(queue->lock);
                for (size_t i = 0; i < count; i++) {
                    if (queue->queued == queue->capacity) { queue->read = (queue->read + 1) % queue->capacity; queue->queued--; }
                    queue->ring[queue->write * 2] = block[i * 2]; queue->ring[queue->write * 2 + 1] = block[i * 2 + 1];
                    queue->write = (queue->write + 1) % queue->capacity; queue->queued++;
                }
            }
            queue->eof = true;
        });
        // The reader may be waiting on stdin when a device is unplugged. Process exit releases it.
        input.detach();
        DWORD task = 0;
        HANDLE priority = AvSetMmThreadCharacteristicsW(L"Audio", &task);
        BYTE* initial = nullptr;
        check(render->GetBuffer(frames, &initial));
        check(render->ReleaseBuffer(frames, AUDCLNT_BUFFERFLAGS_SILENT));
        check(client->Start());
        std::cout << "{\"ready\":true,\"rate\":" << rate << ",\"bits\":"
            << format.Format.wBitsPerSample << ",\"floating\":" << (floating ? "true" : "false")
            << ",\"device\":" << deviceName(device.p) << "}" << std::endl;
        while (true) {
            UINT32 padding = 0; check(client->GetCurrentPadding(&padding));
            UINT32 available = frames - padding;
            if (!available) { Sleep(2); continue; }
            BYTE* buffer = nullptr; check(render->GetBuffer(available, &buffer));
            {
                std::lock_guard<std::mutex> hold(queue->lock);
                if (queue->eof && queue->queued == 0) {
                    render->ReleaseBuffer(available, AUDCLNT_BUFFERFLAGS_SILENT); break;
                }
                for (UINT32 frame = 0; frame < available; frame++) {
                    bool has = queue->queued > 0;
                    for (int channel = 0; channel < 2; channel++) {
                        float value = has ? queue->ring[queue->read * 2 + channel] : 0;
                        if (!std::isfinite(value)) value = 0;
                        value = std::clamp(value, -1.0f, 1.0f);
                        BYTE* out = buffer + frame * format.Format.nBlockAlign
                            + channel * format.Format.wBitsPerSample / 8;
                        if (floating) memcpy(out, &value, 4);
                        else {
                            int bits = format.Format.wBitsPerSample;
                            double scale = bits == 32 ? 2147483647.0 : bits == 24 ? 8388607.0 : 32767.0;
                            int32_t pcm = (int32_t)std::llround(value * scale);
                            for (int b = 0; b < bits / 8; b++) out[b] = (uint32_t)pcm >> (8 * b);
                        }
                    }
                    if (has) { queue->read = (queue->read + 1) % queue->capacity; queue->queued--; }
                }
            }
            check(render->ReleaseBuffer(available, 0));
            Sleep(2);
        }
        client->Stop();
        if (priority) AvRevertMmThreadCharacteristics(priority);
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << std::endl;
        return 1;
    }
}

