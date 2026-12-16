// ==UserScript==
// @name         Plyr & HTML5 Fast M4A Audio Downloader (All Blocks & CSP)
// @namespace    Violentmonkey Scripts
// @version      5.1
// @updateURL    https://raw.githubusercontent.com/Rizkyy158/plyr-html5-fast-m4a-downloader/main/plyr-html5-fast-m4a-downloader.user.js
// @downloadURL  https://raw.githubusercontent.com/Rizkyy158/plyr-html5-fast-m4a-downloader/main/plyr-html5-fast-m4a-downloader.user.js
// @description  Tombol download .m4a cepat di SEMUA blok/tab video (iframe, CSP, sandbox, Trusted Types) dengan auto-hide fullscreen, progres & cancel
// @match        *://*/*
// @include      *
// @grant        GM_download
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @connect      *
// @run-at       document-start
// @inject-into  auto
// @updateURL    https://raw.githubusercontent.com/justikky/plyr-html5-fast-m4a-downloader/main/plyr-html5-fast-m4a-downloader.user.js
// @downloadURL  https://raw.githubusercontent.com/justikky/plyr-html5-fast-m4a-downloader/main/plyr-html5-fast-m4a-downloader.user.js
// ==/UserScript==

(function () {
    'use strict';

    const MAX_CONCURRENCY = 8;
    const SEGMENT_TIMEOUT_MS = 12000;
    const MAX_RETRIES = 3;
    const DEBUG = false; // ubah ke true untuk melihat log "[M4A]" di Console (F12)

    const log = (...a) => { if (DEBUG) { try { console.log('[M4A]', location.href.slice(0, 80), ...a); } catch (_) {} } };
    const safe = (fn) => { try { return fn(); } catch (e) { log('error', e && e.message); } };

    // ------------------------------------------------------------------
    // Penangkap URL media (urut berdasarkan waktu tangkap)
    // ------------------------------------------------------------------
    let seqCounter = 0;
    const captured = []; // { url, seq }
    const mediaRegex = /\.(mp4|webm|mkv|mov|m4a|mp3|m3u8)(\?|$)/i;
    const playableRegex = /\.(mp4|m4a|mov|m3u8)(\?|$)/i;

    function recordUrl(rawUrl, baseHref = location.href) {
        try {
            const fullUrl = new URL(rawUrl, baseHref).href;
            if (!mediaRegex.test(fullUrl)) return;
            const idx = captured.findIndex(c => c.url === fullUrl);
            if (idx !== -1) captured.splice(idx, 1);
            captured.push({ url: fullUrl, seq: ++seqCounter });
            log('captured', fullUrl);
        } catch (_) {}
    }

    function hookNetwork(win) {
        try {
            if (!win || win.__vmM4aNetHooked) return;
            win.__vmM4aNetHooked = true;

            if (typeof win.fetch === 'function') {
                const nativeFetch = win.fetch.bind(win);
                win.__vmNativeFetch = nativeFetch;
                win.fetch = async function (...args) {
                    const url = typeof args[0] === 'string' ? args[0] : args[0]?.url;
                    if (url) recordUrl(url, win.location?.href || location.href);
                    return nativeFetch(...args);
                };
            }

            if (win.XMLHttpRequest && win.XMLHttpRequest.prototype) {
                const origOpen = win.XMLHttpRequest.prototype.open;
                win.XMLHttpRequest.prototype.open = function (method, url, ...rest) {
                    if (typeof url === 'string') {
                        recordUrl(url, win.location?.href || location.href);
                    }
                    return origOpen.call(this, method, url, ...rest);
                };
            }
        } catch (_) {}
    }

    function setupPerformanceCapture(win) {
        try {
            if (!win || win.__vmM4aPerfHooked) return;
            win.__vmM4aPerfHooked = true;

            const scanEntries = (list) => {
                for (const entry of list) {
                    if (entry && entry.name) {
                        recordUrl(entry.name, win.location?.href || location.href);
                    }
                }
            };

            if (win.performance && typeof win.performance.getEntriesByType === 'function') {
                scanEntries(win.performance.getEntriesByType('resource'));
            }

            if (typeof win.PerformanceObserver === 'function') {
                const po = new win.PerformanceObserver((list) => {
                    scanEntries(list.getEntries());
                });
                try {
                    po.observe({ type: 'resource', buffered: true });
                } catch (_) {
                    po.observe({ entryTypes: ['resource'] });
                }
            }
        } catch (_) {}
    }

    hookNetwork(window);
    setupPerformanceCapture(window);
    try {
        if (typeof unsafeWindow !== 'undefined' && unsafeWindow !== window) {
            hookNetwork(unsafeWindow);
            setupPerformanceCapture(unsafeWindow);
        }
    } catch (_) {}

    // ------------------------------------------------------------------
    // Iframe sandbox
    // ------------------------------------------------------------------
    function relaxIframeSandbox(iframe) {
        try {
            if (!iframe || iframe.tagName !== 'IFRAME') return;
            let sb = iframe.getAttribute('sandbox');
            if (sb === null || sb.trim() === '') return;
            let changed = false;
            if (!/\ballow-same-origin\b/i.test(sb)) { sb += ' allow-same-origin'; changed = true; }
            if (!/\ballow-downloads\b/i.test(sb)) { sb += ' allow-downloads'; changed = true; }
            if (changed) iframe.setAttribute('sandbox', sb.trim());
        } catch (_) {}
    }

    try {
        const origSetAttribute = Element.prototype.setAttribute;
        Element.prototype.setAttribute = function (name, value) {
            if (this.tagName === 'IFRAME' && typeof name === 'string' && name.toLowerCase() === 'sandbox') {
                let strVal = String(value || '');
                if (strVal.trim() !== '') {
                    if (!/\ballow-same-origin\b/i.test(strVal)) strVal += ' allow-same-origin';
                    if (!/\ballow-downloads\b/i.test(strVal)) strVal += ' allow-downloads';
                    value = strVal.trim();
                }
            }
            return origSetAttribute.call(this, name, value);
        };
    } catch (_) {}

    // ------------------------------------------------------------------
    // Helper UI aman CSP / Trusted Types (TANPA innerHTML & TANPA <style>)
    // ------------------------------------------------------------------
    function setImp(el, styles) {
        for (const k in styles) {
            try { el.style.setProperty(k, styles[k], 'important'); } catch (_) {}
        }
    }
    const hideEl = (el) => { try { el.style.setProperty('display', 'none', 'important'); } catch (_) {} };
    const showEl = (el) => { try { el.style.setProperty('display', 'inline-flex', 'important'); } catch (_) {} };
    const FORCE_VISIBLE = {
        display: 'inline-flex',
        'align-items': 'center',
        'justify-content': 'center',
        visibility: 'visible',
        opacity: '1',
        'pointer-events': 'auto',
        position: 'relative',
        width: 'auto',
        'min-width': '32px',
        height: 'auto',
        'flex-shrink': '0'
    };

    function makeIcon(doc, pathD, size) {
        const NS = 'http://www.w3.org/2000/svg';
        const svg = doc.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        setImp(svg, { width: size + 'px', height: size + 'px', fill: 'currentColor' });
        const p = doc.createElementNS(NS, 'path');
        p.setAttribute('d', pathD);
        svg.appendChild(p);
        return svg;
    }

    const ICON_DOWNLOAD = 'M12 16l-5-5h3V4h4v7h3l-5 5zm-7 2h14v2H5v-2z';
    const ICON_CLOSE = 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z';

    function createAbortError() {
        const err = new Error('Download dibatalkan');
        err.name = 'AbortError';
        return err;
    }

    // ------------------------------------------------------------------
    // Deteksi Fullscreen & Auto-Hide Tombol Melayang
    // ------------------------------------------------------------------
    function isFullscreenMode(doc, container) {
        try {
            const d = doc || document;
            if (d.fullscreenElement || d.webkitFullscreenElement || d.mozFullScreenElement || d.msFullscreenElement) {
                return true;
            }
            try {
                const topDoc = window.top.document;
                if (topDoc && (topDoc.fullscreenElement || topDoc.webkitFullscreenElement || topDoc.mozFullScreenElement || topDoc.msFullscreenElement)) {
                    return true;
                }
            } catch (_) {}

            const win = d.defaultView || window;
            if (win.matchMedia && win.matchMedia('(display-mode: fullscreen)').matches) {
                return true;
            }
            if (win !== win.top && win.screen && win.innerWidth >= win.screen.width - 2 && win.innerHeight >= win.screen.height - 2) {
                return true;
            }
            if (container && container.closest) {
                if (container.closest('.plyr--fullscreen, .plyr--fullscreen-fallback, .vjs-fullscreen, .jw-flag-fullscreen, .dplayer-fulled, .art-fullscreen')) {
                    return true;
                }
            }
        } catch (_) {}
        return false;
    }

    function syncFullscreenVisibility(doc = document) {
        try {
            const wraps = doc.querySelectorAll('.vm-m4a-float-wrap');
            wraps.forEach((wrapper) => {
                const container = wrapper.parentElement;
                const fs = isFullscreenMode(doc, container);
                if (fs) {
                    if (!wrapper.__vmFsHidden) {
                        wrapper.__vmFsHidden = true;
                        hideEl(wrapper);
                        container?.querySelectorAll('.vm-m4a-cut-panel').forEach(p => {
                            try { p.remove(); } catch (_) {}
                        });
                    }
                } else if (wrapper.__vmFsHidden) {
                    wrapper.__vmFsHidden = false;
                    setImp(wrapper, { display: 'flex' });
                }
            });
        } catch (_) {}
    }

    // ------------------------------------------------------------------
    // Jaringan cepat (native fetch + fallback GM_xmlhttpRequest + retry)
    // ------------------------------------------------------------------
    function fetchViaGM(url, responseType, cancelCtx) {
        if (cancelCtx?.aborted) return Promise.reject(createAbortError());

        return new Promise((resolve, reject) => {
            let req = null;
            const cleanup = () => {
                if (req && cancelCtx) cancelCtx.gmRequests.delete(req);
            };

            req = GM_xmlhttpRequest({
                method: 'GET',
                url,
                responseType,
                timeout: SEGMENT_TIMEOUT_MS,
                headers: { Referer: cancelCtx?.referer || location.href },
                onload: (res) => {
                    cleanup();
                    if (cancelCtx?.aborted) return reject(createAbortError());
                    if (res.status >= 200 && res.status < 300) {
                        resolve(res.response);
                    } else {
                        reject(new Error(`HTTP ${res.status}`));
                    }
                },
                onerror: () => {
                    cleanup();
                    if (cancelCtx?.aborted) return reject(createAbortError());
                    reject(new Error('Network error'));
                },
                ontimeout: () => {
                    cleanup();
                    if (cancelCtx?.aborted) return reject(createAbortError());
                    reject(new Error('Request timeout'));
                },
                onabort: () => {
                    cleanup();
                    reject(createAbortError());
                }
            });

            if (req && cancelCtx) cancelCtx.gmRequests.add(req);
        });
    }

    async function fetchFast(url, responseType, cancelCtx) {
        if (cancelCtx?.aborted) throw createAbortError();

        if (!cancelCtx.forceGm) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), SEGMENT_TIMEOUT_MS);
            cancelCtx.abortControllers.add(controller);

            try {
                const fetchFn = window.__vmNativeFetch || window.fetch.bind(window);
                const res = await fetchFn(url, {
                    signal: controller.signal,
                    credentials: 'omit'
                });
                clearTimeout(timer);
                cancelCtx.abortControllers.delete(controller);

                if (cancelCtx.aborted) throw createAbortError();
                if (!res.ok) throw new Error(`HTTP ${res.status}`);

                return responseType === 'arraybuffer'
                    ? await res.arrayBuffer()
                    : await res.text();
            } catch (err) {
                clearTimeout(timer);
                cancelCtx.abortControllers.delete(controller);
                if (cancelCtx.aborted) throw createAbortError();
                if (err.name === 'TypeError') {
                    cancelCtx.forceGm = true;
                }
            }
        }

        return fetchViaGM(url, responseType, cancelCtx);
    }

    async function fetchWithRetry(url, responseType, cancelCtx) {
        let lastErr;
        for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
            if (cancelCtx?.aborted) throw createAbortError();
            try {
                return await fetchFast(url, responseType, cancelCtx);
            } catch (err) {
                if (cancelCtx?.aborted || err?.name === 'AbortError') throw createAbortError();
                lastErr = err;
                await new Promise(r => setTimeout(r, 250 * (attempt + 1)));
            }
        }
        throw lastErr;
    }

    // ------------------------------------------------------------------
    // Nama file (ikut label blok aktif; fallback ke durasi video)
    // ------------------------------------------------------------------
    function getActiveBlockSuffix(video) {
        try {
            const topDoc = window.top.document;
            const activeTab = topDoc.querySelector(
                '[role="tab"][aria-selected="true"], .nav-link.active, .tab.active, .tabs .active, .btn-group .active, .selected, .current'
            );
            const raw = (activeTab?.textContent || '').trim().replace(/\s+/g, ' ');
            if (raw && raw.length <= 25) {
                const clean = raw.replace(/[\\/:*?"<>|]/g, '_');
                return ` [${clean}]`;
            }
        } catch (_) {}
        try {
            const d = video && video.duration;
            if (d && isFinite(d) && d > 0) {
                const m = Math.floor(d / 60);
                const s = Math.floor(d % 60);
                return ` [${m}m${String(s).padStart(2, '0')}s]`;
            }
        } catch (_) {}
        return '';
    }

    function fmtTag(sec) {
        sec = Math.max(0, Math.floor(sec));
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const x = sec % 60;
        return (h ? `${h}h` : '') + `${String(m).padStart(h ? 2 : 1, '0')}m${String(x).padStart(2, '0')}s`;
    }

    function cutTag(cut) {
        if (!cut) return '';
        return ` [${fmtTag(cut.start)}-${cut.end == null ? 'akhir' : fmtTag(cut.end)}]`;
    }

    function getSafeTitle(video) {
        let title = '';
        try {
            title = window.top.document.title;
        } catch (_) {
            title = document.title;
        }
        const base = (title || document.title || 'audio')
            .replace(/[\\/:*?"<>|]/g, '_')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 90);
        return `${base}${getActiveBlockSuffix(video)}`;
    }

    // ------------------------------------------------------------------
    // Pembuat kontainer ISO-BMFF (.m4a) dari frame AAC mentah
    // ------------------------------------------------------------------
    const AAC_SAMPLE_RATES = [
        96000, 88200, 64000, 48000, 44100, 32000,
        24000, 22050, 16000, 12000, 11025, 8000, 7350
    ];

    function applyTrim(frames, durs, sampleRate, skipSec, takeSec) {
        const skipU = Math.max(0, skipSec || 0) * sampleRate;
        const endU = (takeSec == null || !isFinite(takeSec)) ? Infinity : skipU + takeSec * sampleRate;
        const outF = [];
        const outD = [];
        let t = 0;
        for (let i = 0; i < frames.length; i++) {
            const d = (durs && durs[i]) || 1024;
            const st = t;
            t += d;
            if (t <= skipU) continue;
            if (st >= endU) break;
            outF.push(frames[i]);
            outD.push(d);
        }
        return { frames: outF, durs: outD };
    }

    function buildM4aBlob(frames, config) {
        let {
            sampleRate = 44100,
            channelCount = 2,
            audioSpecificConfig,
            sampleDurations = null,
            trim = null
        } = config;

        if (trim) {
            const r = applyTrim(frames, sampleDurations, sampleRate, trim.skipSec, trim.takeSec);
            frames = r.frames;
            sampleDurations = r.durs;
            if (frames.length === 0) throw new Error('Rentang waktu di luar durasi audio');
        }

        const frameCount = frames.length;
        if (frameCount === 0) {
            throw new Error('Tidak ada frame audio AAC yang ditemukan');
        }

        let totalPayloadBytes = 0;
        for (let i = 0; i < frameCount; i++) {
            totalPayloadBytes += frames[i].byteLength;
        }

        let totalSamples = 0;
        const sttsEntries = [];
        if (sampleDurations && sampleDurations.length === frameCount) {
            for (let i = 0; i < frameCount; i++) {
                const dur = sampleDurations[i] || 1024;
                totalSamples += dur;
                const last = sttsEntries[sttsEntries.length - 1];
                if (last && last.delta === dur) {
                    last.count++;
                } else {
                    sttsEntries.push({ count: 1, delta: dur });
                }
            }
        } else {
            totalSamples = frameCount * 1024;
            sttsEntries.push({ count: frameCount, delta: 1024 });
        }

        const asc = audioSpecificConfig || new Uint8Array([0x12, 0x10]);

        const strBytes = (s) => {
            const arr = new Uint8Array(s.length);
            for (let i = 0; i < s.length; i++) arr[i] = s.charCodeAt(i);
            return arr;
        };

        const concat = (arrays) => {
            let len = 0;
            for (const a of arrays) len += a.byteLength;
            const out = new Uint8Array(len);
            let off = 0;
            for (const a of arrays) {
                out.set(a, off);
                off += a.byteLength;
            }
            return out;
        };

        const box = (type, ...children) => {
            const body = concat(children);
            const out = new Uint8Array(8 + body.byteLength);
            new DataView(out.buffer).setUint32(0, out.byteLength >>> 0, false);
            out.set(strBytes(type), 4);
            out.set(body, 8);
            return out;
        };

        const fullBox = (type, version, flags, ...children) => {
            const vf = new Uint8Array(4);
            vf[0] = version & 0xff;
            vf[1] = (flags >> 16) & 0xff;
            vf[2] = (flags >> 8) & 0xff;
            vf[3] = flags & 0xff;
            return box(type, vf, ...children);
        };

        const u32 = (val) => {
            const b = new Uint8Array(4);
            new DataView(b.buffer).setUint32(0, val >>> 0, false);
            return b;
        };

        const u16 = (val) => {
            const b = new Uint8Array(2);
            new DataView(b.buffer).setUint16(0, val & 0xffff, false);
            return b;
        };

        const unityMatrix = concat([
            u32(0x00010000), u32(0), u32(0),
            u32(0), u32(0x00010000), u32(0),
            u32(0), u32(0), u32(0x40000000)
        ]);

        const ftyp = box('ftyp', strBytes('M4A '), u32(0), strBytes('M4A '), strBytes('mp42'), strBytes('isom'));

        const mvhd = fullBox('mvhd', 0, 0,
            u32(0), u32(0),
            u32(sampleRate),
            u32(totalSamples),
            u32(0x00010000),
            u16(0x0100),
            new Uint8Array(10),
            unityMatrix,
            new Uint8Array(24),
            u32(2)
        );

        const tkhd = fullBox('tkhd', 0, 3,
            u32(0), u32(0),
            u32(1),
            u32(0),
            u32(totalSamples),
            new Uint8Array(8),
            u16(0),
            u16(1),
            u16(0x0100),
            u16(0),
            unityMatrix,
            u32(0),
            u32(0)
        );

        const mdhd = fullBox('mdhd', 0, 0,
            u32(0), u32(0),
            u32(sampleRate),
            u32(totalSamples),
            u16(0x55c4),
            u16(0)
        );

        const hdlr = fullBox('hdlr', 0, 0,
            u32(0),
            strBytes('soun'),
            new Uint8Array(12),
            strBytes('SoundHandler\0')
        );

        const smhd = fullBox('smhd', 0, 0, u16(0), u16(0));
        const urlBox = fullBox('url ', 0, 1);
        const dref = fullBox('dref', 0, 0, u32(1), urlBox);
        const dinf = box('dinf', dref);

        const decSpecInfo = concat([new Uint8Array([0x05, asc.byteLength]), asc]);
        const decConfigLen = 13 + decSpecInfo.byteLength;
        const decConfig = concat([
            new Uint8Array([0x04, decConfigLen, 0x40, 0x15, 0x00, 0x00, 0x00]),
            u32(128000),
            u32(128000),
            decSpecInfo
        ]);
        const slConfig = new Uint8Array([0x06, 0x01, 0x02]);
        const esDescrLen = 3 + decConfig.byteLength + slConfig.byteLength;
        const esdsPayload = concat([
            new Uint8Array([0x03, esDescrLen, 0x00, 0x01, 0x00]),
            decConfig,
            slConfig
        ]);
        const esds = fullBox('esds', 0, 0, esdsPayload);

        const mp4a = box('mp4a',
            new Uint8Array(6),
            u16(1),
            new Uint8Array(8),
            u16(channelCount),
            u16(16),
            u16(0),
            u16(0),
            u32((sampleRate << 16) >>> 0),
            esds
        );
        const stsd = fullBox('stsd', 0, 0, u32(1), mp4a);

        const sttsBody = new Uint8Array(4 + sttsEntries.length * 8);
        const sttsView = new DataView(sttsBody.buffer);
        sttsView.setUint32(0, sttsEntries.length >>> 0, false);
        for (let i = 0; i < sttsEntries.length; i++) {
            sttsView.setUint32(4 + i * 8, sttsEntries[i].count >>> 0, false);
            sttsView.setUint32(8 + i * 8, sttsEntries[i].delta >>> 0, false);
        }
        const stts = fullBox('stts', 0, 0, sttsBody);

        const stsc = fullBox('stsc', 0, 0, u32(1), u32(1), u32(frameCount), u32(1));

        const stszBody = new Uint8Array(8 + frameCount * 4);
        const stszView = new DataView(stszBody.buffer);
        stszView.setUint32(0, 0, false);
        stszView.setUint32(4, frameCount >>> 0, false);
        for (let i = 0; i < frameCount; i++) {
            stszView.setUint32(8 + i * 4, frames[i].byteLength >>> 0, false);
        }
        const stsz = fullBox('stsz', 0, 0, stszBody);

        const stco = fullBox('stco', 0, 0, u32(1), u32(0));

        const stbl = box('stbl', stsd, stts, stsc, stsz, stco);
        const minf = box('minf', smhd, dinf, stbl);
        const mdia = box('mdia', mdhd, hdlr, minf);
        const trak = box('trak', tkhd, mdia);
        const moov = box('moov', mvhd, trak);

        const mdatOffset = ftyp.byteLength + moov.byteLength + 8;
        new DataView(moov.buffer).setUint32(moov.byteLength - 4, mdatOffset >>> 0, false);

        const mdatHeader = new Uint8Array(8);
        const mdatView = new DataView(mdatHeader.buffer);
        mdatView.setUint32(0, (8 + totalPayloadBytes) >>> 0, false);
        mdatHeader.set(strBytes('mdat'), 4);

        return new Blob([ftyp, moov, mdatHeader, ...frames], { type: 'audio/mp4' });
    }

    // ------------------------------------------------------------------
    // Demuxer MPEG-TS (.ts) -> frame AAC mentah
    // ------------------------------------------------------------------
    // Frame AAC-LC hening (mono & stereo)
    const SILENT_AAC = {
        1: new Uint8Array([0x00, 0xc8, 0x00, 0x80, 0x23, 0x80]),
        2: new Uint8Array([0x21, 0x00, 0x49, 0x90, 0x02, 0x19, 0x00, 0x23, 0x80])
    };

    // Cek apakah data benar-benar MPEG-TS (bukan halaman error / potongan rusak)
    function looksLikeTs(buf) {
        const d = new Uint8Array(buf);
        const limit = Math.min(d.length - 376, 65536);
        for (let i = 0; i < limit; i++) {
            if (d[i] === 0x47 && d[i + 188] === 0x47 && d[i + 376] === 0x47) return true;
        }
        return false;
    }

    class TsAacExtractor {
        constructor() {
            this.pmtPid = -1;
            this.audioPid = -1;
            this.pesChunks = [];
            this.adtsRemainder = new Uint8Array(0);
            this.frames = [];
            this.sampleRate = 44100;
            this.channelCount = 2;
            this.audioSpecificConfig = null;
            this.expectedSec = 0;
            this.lastCount = 0;
            this.paddedFrames = 0;
            this.emptySegments = 0;
        }

        pushSegment(arrayBuffer) {
            const data = new Uint8Array(arrayBuffer);
            const len = data.length;
            let i = 0;

            while (i + 188 <= len) {
                if (data[i] !== 0x47) {
                    i++;
                    continue;
                }

                const b1 = data[i + 1];
                const b2 = data[i + 2];
                const b3 = data[i + 3];
                const pusi = (b1 & 0x40) !== 0;
                const pid = ((b1 & 0x1f) << 8) | b2;
                const afc = (b3 >> 4) & 0x03;

                if (afc === 1 || afc === 3) {
                    let payloadOffset = i + 4;
                    if (afc === 3) {
                        payloadOffset += 1 + data[i + 4];
                    }

                    if (payloadOffset < i + 188) {
                        const payload = data.subarray(payloadOffset, i + 188);

                        if (pid === 0x0000) {
                            this.parsePat(payload, pusi);
                        } else if (pid === this.pmtPid) {
                            this.parsePmt(payload, pusi);
                        } else if (pid === this.audioPid) {
                            if (pusi && this.pesChunks.length > 0) {
                                this.flushPes();
                            }
                            this.pesChunks.push(payload);
                        }
                    }
                }
                i += 188;
            }
        }

        parsePat(payload, pusi) {
            let off = pusi ? 1 + payload[0] : 0;
            if (off + 8 > payload.length || payload[off] !== 0x00) return;
            const secLen = ((payload[off + 1] & 0x0f) << 8) | payload[off + 2];
            const end = Math.min(off + 3 + secLen - 4, payload.length);
            for (let p = off + 8; p + 4 <= end; p += 4) {
                const progNum = (payload[p] << 8) | payload[p + 1];
                const pid = ((payload[p + 2] & 0x1f) << 8) | payload[p + 3];
                if (progNum !== 0) {
                    this.pmtPid = pid;
                    break;
                }
            }
        }

        parsePmt(payload, pusi) {
            let off = pusi ? 1 + payload[0] : 0;
            if (off + 12 > payload.length || payload[off] !== 0x02) return;
            const secLen = ((payload[off + 1] & 0x0f) << 8) | payload[off + 2];
            const progInfoLen = ((payload[off + 10] & 0x0f) << 8) | payload[off + 11];
            const end = Math.min(off + 3 + secLen - 4, payload.length);
            let p = off + 12 + progInfoLen;
            while (p + 5 <= end) {
                const streamType = payload[p];
                const elemPid = ((payload[p + 1] & 0x1f) << 8) | payload[p + 2];
                const esInfoLen = ((payload[p + 3] & 0x0f) << 8) | payload[p + 4];
                if (streamType === 0x0f) {
                    this.audioPid = elemPid;
                    break;
                }
                p += 5 + esInfoLen;
            }
        }

        flushPes() {
            let total = 0;
            for (const c of this.pesChunks) total += c.byteLength;
            const pes = new Uint8Array(total);
            let off = 0;
            for (const c of this.pesChunks) {
                pes.set(c, off);
                off += c.byteLength;
            }
            this.pesChunks.length = 0;

            if (pes.length < 9) return;
            if (pes[0] !== 0x00 || pes[1] !== 0x00 || pes[2] !== 0x01) return;

            const pesHeaderDataLen = pes[8];
            const esStart = 9 + pesHeaderDataLen;
            if (esStart >= pes.length) return;

            const esData = pes.subarray(esStart);
            this.parseAdts(esData);
        }

        parseAdts(newData) {
            let buf;
            if (this.adtsRemainder.byteLength > 0) {
                buf = new Uint8Array(this.adtsRemainder.byteLength + newData.byteLength);
                buf.set(this.adtsRemainder, 0);
                buf.set(newData, this.adtsRemainder.byteLength);
            } else {
                buf = newData;
            }

            let pos = 0;
            while (pos + 7 <= buf.length) {
                if (buf[pos] !== 0xff || (buf[pos + 1] & 0xf0) !== 0xf0) {
                    pos++;
                    continue;
                }

                const protectionAbsent = buf[pos + 1] & 0x01;
                const headerLen = protectionAbsent ? 7 : 9;
                const frameLen = ((buf[pos + 3] & 0x03) << 11) |
                                 (buf[pos + 4] << 3) |
                                 ((buf[pos + 5] >> 5) & 0x07);

                if (frameLen < headerLen) {
                    pos++;
                    continue;
                }
                if (pos + frameLen > buf.length) {
                    break;
                }

                if (!this.audioSpecificConfig) {
                    const objType = ((buf[pos + 2] >> 6) & 0x03) + 1;
                    const freqIdx = (buf[pos + 2] >> 2) & 0x0f;
                    const chanCfg = ((buf[pos + 2] & 0x01) << 2) | ((buf[pos + 3] >> 6) & 0x03);
                    this.sampleRate = AAC_SAMPLE_RATES[freqIdx] || 44100;
                    this.channelCount = chanCfg || 2;
                    this.audioSpecificConfig = new Uint8Array([
                        ((objType << 3) | (freqIdx >> 1)) & 0xff,
                        (((freqIdx & 1) << 7) | (chanCfg << 3)) & 0xff
                    ]);
                }

                const rawFrame = buf.slice(pos + headerLen, pos + frameLen);
                this.frames.push(rawFrame);
                pos += frameLen;
            }

            this.adtsRemainder = buf.slice(pos);
        }

        // Akhiri satu segmen: proses sisa data, lalu samakan panjang audio
        // dengan durasi di playlist (bagian yang hilang diisi hening).
        endSegment(expectedSec) {
            if (this.pesChunks.length > 0) this.flushPes();
            const got = this.frames.length - this.lastCount;
            if (got === 0) this.emptySegments++;
            this.expectedSec += expectedSec || 0;
            if (this.audioSpecificConfig) {
                const target = Math.round(this.expectedSec * this.sampleRate / 1024);
                const missing = target - this.frames.length;
                const silent = SILENT_AAC[this.channelCount];
                // Toleransi 0,5 detik agar selisih pembulatan tidak diisi
                if (silent && missing > this.sampleRate / 2048) {
                    for (let i = 0; i < missing; i++) this.frames.push(silent);
                    this.paddedFrames += missing;
                }
            }
            this.lastCount = this.frames.length;
        }

        paddedSeconds() {
            return this.paddedFrames * 1024 / this.sampleRate;
        }

        finish(trim = null) {
            if (this.pesChunks.length > 0) {
                this.flushPes();
            }
            return buildM4aBlob(this.frames, {
                sampleRate: this.sampleRate,
                channelCount: this.channelCount,
                audioSpecificConfig: this.audioSpecificConfig,
                trim
            });
        }
    }

    // ------------------------------------------------------------------
    // Ekstraktor audio MP4 / fMP4 -> .m4a
    // ------------------------------------------------------------------
    function extractAudioFromMp4(arrayBuffer, trim = null) {
        const bytes = new Uint8Array(arrayBuffer);
        const view = new DataView(arrayBuffer);
        const totalLen = bytes.byteLength;

        const readType = (off) => String.fromCharCode(
            bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]
        );

        const iterBoxes = (start, end, cb) => {
            let p = start;
            while (p + 8 <= end) {
                let sz = view.getUint32(p, false);
                const type = readType(p + 4);
                let hdr = 8;
                if (sz === 1 && p + 16 <= end) {
                    sz = Number(view.getBigUint64(p + 8, false));
                    hdr = 16;
                } else if (sz === 0) {
                    sz = end - p;
                }
                if (sz < hdr || p + sz > end) break;
                cb(type, p, p + hdr, p + sz);
                p += sz;
            }
        };

        let audioTrackId = -1;
        let sampleRate = 44100;
        let channelCount = 2;
        let asc = null;
        let stts = [];
        let stsc = [];
        let stsz = [];
        let stco = [];
        let defaultSampleDuration = 1024;
        let defaultSampleSize = 0;

        iterBoxes(0, totalLen, (type, _, bodyStart, boxEnd) => {
            if (type === 'moov') {
                iterBoxes(bodyStart, boxEnd, (mType, __, mBody, mEnd) => {
                    if (mType === 'trak') {
                        let trakId = -1;
                        let isSound = false;
                        let tRate = 44100;
                        let tChan = 2;
                        let tAsc = null;
                        const tStts = [];
                        const tStsc = [];
                        const tStsz = [];
                        const tStco = [];

                        iterBoxes(mBody, mEnd, (tType, ___, tBody, tEnd) => {
                            if (tType === 'tkhd') {
                                const ver = bytes[tBody];
                                trakId = view.getUint32(tBody + (ver === 1 ? 20 : 12), false);
                            } else if (tType === 'mdia') {
                                iterBoxes(tBody, tEnd, (mdType, ____, mdBody, mdEnd) => {
                                    if (mdType === 'mdhd') {
                                        const ver = bytes[mdBody];
                                        tRate = view.getUint32(mdBody + (ver === 1 ? 20 : 12), false) || 44100;
                                    } else if (mdType === 'hdlr') {
                                        if (readType(mdBody + 8) === 'soun') isSound = true;
                                    } else if (mdType === 'minf') {
                                        iterBoxes(mdBody, mdEnd, (miType, _____, miBody, miEnd) => {
                                            if (miType === 'stbl') {
                                                iterBoxes(miBody, miEnd, (sbType, ______, sbBody, sbEnd) => {
                                                    if (sbType === 'stsd') {
                                                        iterBoxes(sbBody + 8, sbEnd, (entryType, _______, eBody, eEnd) => {
                                                            if (entryType === 'mp4a') {
                                                                tChan = view.getUint16(eBody + 16, false) || 2;
                                                                iterBoxes(eBody + 28, eEnd, (subType, ________, subBody, subEnd) => {
                                                                    if (subType === 'esds') {
                                                                        for (let k = subBody + 4; k + 2 < subEnd; k++) {
                                                                            if (bytes[k] === 0x05) {
                                                                                let dLen = 0;
                                                                                let ptr = k + 1;
                                                                                while (ptr < subEnd) {
                                                                                    const b = bytes[ptr++];
                                                                                    dLen = (dLen << 7) | (b & 0x7f);
                                                                                    if ((b & 0x80) === 0) break;
                                                                                }
                                                                                if (ptr + dLen <= subEnd && dLen >= 2) {
                                                                                    tAsc = bytes.slice(ptr, ptr + dLen);
                                                                                    break;
                                                                                }
                                                                            }
                                                                        }
                                                                    }
                                                                });
                                                            }
                                                        });
                                                    } else if (sbType === 'stts') {
                                                        const count = view.getUint32(sbBody + 4, false);
                                                        for (let i = 0; i < count; i++) {
                                                            tStts.push({
                                                                count: view.getUint32(sbBody + 8 + i * 8, false),
                                                                delta: view.getUint32(sbBody + 12 + i * 8, false)
                                                            });
                                                        }
                                                    } else if (sbType === 'stsc') {
                                                        const count = view.getUint32(sbBody + 4, false);
                                                        for (let i = 0; i < count; i++) {
                                                            tStsc.push({
                                                                firstChunk: view.getUint32(sbBody + 8 + i * 12, false),
                                                                samplesPerChunk: view.getUint32(sbBody + 12 + i * 12, false)
                                                            });
                                                        }
                                                    } else if (sbType === 'stsz') {
                                                        const fixedSz = view.getUint32(sbBody + 4, false);
                                                        const count = view.getUint32(sbBody + 8, false);
                                                        for (let i = 0; i < count; i++) {
                                                            tStsz.push(fixedSz || view.getUint32(sbBody + 12 + i * 4, false));
                                                        }
                                                    } else if (sbType === 'stco') {
                                                        const count = view.getUint32(sbBody + 4, false);
                                                        for (let i = 0; i < count; i++) {
                                                            tStco.push(view.getUint32(sbBody + 8 + i * 4, false));
                                                        }
                                                    } else if (sbType === 'co64') {
                                                        const count = view.getUint32(sbBody + 4, false);
                                                        for (let i = 0; i < count; i++) {
                                                            tStco.push(Number(view.getBigUint64(sbBody + 8 + i * 8, false)));
                                                        }
                                                    }
                                                });
                                            }
                                        });
                                    }
                                });
                            }
                        });

                        if (isSound) {
                            audioTrackId = trakId;
                            sampleRate = tRate;
                            channelCount = tChan;
                            asc = tAsc;
                            stts = tStts;
                            stsc = tStsc;
                            stsz = tStsz;
                            stco = tStco;
                        }
                    } else if (mType === 'mvex') {
                        iterBoxes(mBody, mEnd, (mvType, ___, mvBody) => {
                            if (mvType === 'trex') {
                                const tid = view.getUint32(mvBody + 4, false);
                                if (tid === audioTrackId) {
                                    defaultSampleDuration = view.getUint32(mvBody + 12, false) || 1024;
                                    defaultSampleSize = view.getUint32(mvBody + 16, false) || 0;
                                }
                            }
                        });
                    }
                });
            }
        });

        const frames = [];
        const durations = [];

        if (stsz.length > 0 && stco.length > 0) {
            const expandedDur = [];
            for (const item of stts) {
                for (let i = 0; i < item.count; i++) expandedDur.push(item.delta);
            }

            let sampleIdx = 0;
            for (let c = 0; c < stco.length; c++) {
                const chunkNum = c + 1;
                let spc = 1;
                for (let s = 0; s < stsc.length; s++) {
                    if (stsc[s].firstChunk <= chunkNum) spc = stsc[s].samplesPerChunk;
                    else break;
                }
                let offset = stco[c];
                for (let k = 0; k < spc && sampleIdx < stsz.length; k++) {
                    const sz = stsz[sampleIdx];
                    if (offset + sz <= totalLen) {
                        frames.push(bytes.slice(offset, offset + sz));
                        durations.push(expandedDur[sampleIdx] || 1024);
                    }
                    offset += sz;
                    sampleIdx++;
                }
            }
        } else {
            iterBoxes(0, totalLen, (type, boxStart, bodyStart, boxEnd) => {
                if (type === 'moof') {
                    iterBoxes(bodyStart, boxEnd, (fType, __, fBody, fEnd) => {
                        if (fType === 'traf') {
                            let trafTrackId = -1;
                            let tfhdFlags = 0;
                            let baseDataOffset = null;
                            let defDur = defaultSampleDuration;
                            let defSize = defaultSampleSize;

                            iterBoxes(fBody, fEnd, (trType, ___, trBody, trEnd) => {
                                if (trType === 'tfhd') {
                                    tfhdFlags = ((bytes[trBody + 1] << 16) | (bytes[trBody + 2] << 8) | bytes[trBody + 3]) & 0xffffff;
                                    trafTrackId = view.getUint32(trBody + 4, false);
                                    let cur = trBody + 8;
                                    if (tfhdFlags & 0x000001) { baseDataOffset = Number(view.getBigUint64(cur, false)); cur += 8; }
                                    if (tfhdFlags & 0x000002) { cur += 4; }
                                    if (tfhdFlags & 0x000008) { defDur = view.getUint32(cur, false); cur += 4; }
                                    if (tfhdFlags & 0x000010) { defSize = view.getUint32(cur, false); cur += 4; }
                                } else if (trType === 'trun' && trafTrackId === audioTrackId) {
                                    const trFlags = ((bytes[trBody + 1] << 16) | (bytes[trBody + 2] << 8) | bytes[trBody + 3]) & 0xffffff;
                                    const count = view.getUint32(trBody + 4, false);
                                    let cur = trBody + 8;
                                    const dataOffset = (trFlags & 0x000001) ? view.getInt32(cur, false) : 0;
                                    if (trFlags & 0x000001) cur += 4;
                                    if (trFlags & 0x000004) cur += 4;

                                    const base = (baseDataOffset !== null && !(tfhdFlags & 0x020000)) ? baseDataOffset : boxStart;
                                    let samplePtr = base + dataOffset;

                                    for (let s = 0; s < count && cur <= trEnd; s++) {
                                        const dur = (trFlags & 0x000100) ? (view.getUint32(cur, false)) : defDur;
                                        if (trFlags & 0x000100) cur += 4;
                                        const sz = (trFlags & 0x000200) ? (view.getUint32(cur, false)) : defSize;
                                        if (trFlags & 0x000200) cur += 4;
                                        if (trFlags & 0x000400) cur += 4;
                                        if (trFlags & 0x000800) cur += 4;

                                        if (sz > 0 && samplePtr + sz <= totalLen) {
                                            frames.push(bytes.slice(samplePtr, samplePtr + sz));
                                            durations.push(dur || 1024);
                                        }
                                        samplePtr += sz;
                                    }
                                }
                            });
                        }
                    });
                }
            });
        }

        return buildM4aBlob(frames, {
            sampleRate,
            channelCount,
            audioSpecificConfig: asc,
            sampleDurations: durations,
            trim
        });
    }

    function triggerBrowserSave(blob, filename, ownerDoc = document) {
        const blobUrl = URL.createObjectURL(blob);
        const doc = ownerDoc || document;
        const a = doc.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        (doc.body || doc.documentElement).appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    }

    function mergeBuffersFast(initBuf, buffers) {
        let total = initBuf ? initBuf.byteLength : 0;
        for (const b of buffers) {
            if (b) total += b.byteLength;
        }
        const out = new Uint8Array(total);
        let off = 0;
        if (initBuf) {
            out.set(new Uint8Array(initBuf), off);
            off += initBuf.byteLength;
        }
        for (const b of buffers) {
            if (b) {
                out.set(new Uint8Array(b), off);
                off += b.byteLength;
            }
        }
        return out.buffer;
    }

    // ------------------------------------------------------------------
    // Unduh HLS (.m3u8) -> .m4a
    // ------------------------------------------------------------------
    async function downloadHlsAsM4a(m3u8Url, setStatus, cancelCtx, ownerDoc, video, cut) {
        const rawSegments = [];
        try {
            setStatus('0%');
            let playlistUrl = m3u8Url;
            let playlistText = await fetchWithRetry(playlistUrl, 'text', cancelCtx);

            if (playlistText.includes('#EXT-X-STREAM-INF')) {
                const lines = playlistText.split(/\r?\n/);

                let audioUri = null;
                for (const rawLine of lines) {
                    const line = rawLine.trim();
                    if (line.startsWith('#EXT-X-MEDIA:') && /TYPE=AUDIO/i.test(line)) {
                        const uriMatch = line.match(/URI="([^"]+)"/i);
                        if (uriMatch) {
                            audioUri = uriMatch[1];
                            if (/DEFAULT=YES/i.test(line)) break;
                        }
                    }
                }

                if (audioUri) {
                    playlistUrl = new URL(audioUri, playlistUrl).href;
                    playlistText = await fetchWithRetry(playlistUrl, 'text', cancelCtx);
                } else {
                    let bestBandwidth = -1;
                    let bestUri = null;
                    for (let i = 0; i < lines.length; i++) {
                        const line = lines[i].trim();
                        if (line.startsWith('#EXT-X-STREAM-INF')) {
                            const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
                            const bw = bwMatch ? parseInt(bwMatch[1], 10) : 0;
                            const nextLine = (lines[i + 1] || '').trim();
                            if (nextLine && !nextLine.startsWith('#') && bw >= bestBandwidth) {
                                bestBandwidth = bw;
                                bestUri = nextLine;
                            }
                        }
                    }
                    if (bestUri) {
                        playlistUrl = new URL(bestUri, playlistUrl).href;
                        playlistText = await fetchWithRetry(playlistUrl, 'text', cancelCtx);
                    }
                }
            }

            const lines = playlistText.split(/\r?\n/);
            let segments = [];
            const segDurations = [];
            let pendingDur = 0;
            let initSegmentUrl = null;
            let keyInfo = null;
            let mediaSequence = 0;

            for (const rawLine of lines) {
                const line = rawLine.trim();
                if (!line) continue;

                if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
                    mediaSequence = parseInt(line.split(':')[1], 10) || 0;
                } else if (line.startsWith('#EXTINF:')) {
                    pendingDur = parseFloat(line.slice(8)) || 0;
                } else if (line.startsWith('#EXT-X-MAP:')) {
                    const uriMatch = line.match(/URI="([^"]+)"/i);
                    if (uriMatch) {
                        initSegmentUrl = new URL(uriMatch[1], playlistUrl).href;
                    }
                } else if (line.startsWith('#EXT-X-KEY:')) {
                    const methodMatch = line.match(/METHOD=([^,]+)/i);
                    const method = methodMatch ? methodMatch[1].toUpperCase() : 'NONE';
                    if (method === 'AES-128') {
                        const uriMatch = line.match(/URI="([^"]+)"/i);
                        const ivMatch = line.match(/IV=0x([0-9a-fA-F]+)/i);
                        if (uriMatch) {
                            keyInfo = {
                                uri: new URL(uriMatch[1], playlistUrl).href,
                                ivHex: ivMatch ? ivMatch[1] : null
                            };
                        }
                    } else if (method !== 'NONE') {
                        throw new Error(`Stream terenkripsi DRM (${method})`);
                    }
                } else if (!line.startsWith('#')) {
                    segments.push(new URL(line, playlistUrl).href);
                    segDurations.push(pendingDur);
                    pendingDur = 0;
                }
            }

            if (segments.length === 0) {
                throw new Error('Tidak ada segmen ditemukan di .m3u8');
            }

            let origIdx = null;
            let trim = null;
            if (cut) {
                const total = segDurations.reduce((a, b) => a + b, 0);
                if (!(total > 0)) throw new Error('Playlist tanpa info durasi, fitur potong tidak didukung');
                const endT = cut.end == null ? Infinity : cut.end;
                let acc = 0;
                let firstStart = 0;
                const selUrls = [];
                const selIdx = [];
                for (let i = 0; i < segments.length; i++) {
                    const st = acc;
                    acc += segDurations[i];
                    if (acc <= cut.start) continue;
                    if (st >= endT) break;
                    if (!selUrls.length) firstStart = st;
                    selUrls.push(segments[i]);
                    selIdx.push(i);
                }
                if (!selUrls.length) throw new Error('Rentang waktu di luar durasi audio');
                segments = selUrls;
                origIdx = selIdx;
                trim = { skipSec: cut.start - firstStart, takeSec: cut.end == null ? null : cut.end - cut.start };
            }

            const usedDurations = origIdx ? origIdx.map((i) => segDurations[i]) : segDurations;

            let cryptoKey = null;
            if (keyInfo) {
                const keyBuf = await fetchWithRetry(keyInfo.uri, 'arraybuffer', cancelCtx);
                cryptoKey = await crypto.subtle.importKey(
                    'raw',
                    keyBuf,
                    { name: 'AES-CBC' },
                    false,
                    ['decrypt']
                );
            }

            const isFmp4 = Boolean(initSegmentUrl);
            const tsExtractor = isFmp4 ? null : new TsAacExtractor();
            rawSegments.length = segments.length;

            let completed = 0;
            let nextIndex = 0;
            let demuxCursor = 0;
            let lastRenderedPct = -1;

            async function decryptIfNeeded(buf, idx) {
                if (!cryptoKey || !keyInfo) return buf;
                const iv = new Uint8Array(16);
                if (keyInfo.ivHex) {
                    const padded = keyInfo.ivHex.padStart(32, '0');
                    for (let b = 0; b < 16; b++) {
                        iv[b] = parseInt(padded.substr(b * 2, 2), 16);
                    }
                } else {
                    const seq = mediaSequence + (origIdx ? origIdx[idx] : idx);
                    new DataView(iv.buffer).setUint32(12, seq, false);
                }
                return crypto.subtle.decrypt({ name: 'AES-CBC', iv }, cryptoKey, buf);
            }

            // Probe segmen pertama dulu agar status CORS / forceGm terkunci sebelum worker paralel jalan
            async function fetchSegment(idx) {
                let out = null;
                for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
                    const raw = await fetchWithRetry(segments[idx], 'arraybuffer', cancelCtx);
                    if (cancelCtx.aborted) return raw;
                    out = await decryptIfNeeded(raw, idx);
                    if (isFmp4 || looksLikeTs(out)) break;
                    log('segmen tidak valid, unduh ulang', idx);
                    await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
                }
                return out;
            }

            const firstBuf = await fetchSegment(0);
            if (cancelCtx.aborted) throw createAbortError();
            rawSegments[0] = firstBuf;
            if (!isFmp4) {
                tsExtractor.pushSegment(rawSegments[0]);
                tsExtractor.endSegment(usedDurations[0]);
                rawSegments[0] = null;
                demuxCursor = 1;
            }
            completed = 1;
            nextIndex = 1;
            const initPct = Math.round((completed / segments.length) * 100);
            lastRenderedPct = initPct;
            setStatus(`${initPct}%`);

            async function worker() {
                while (nextIndex < segments.length && !cancelCtx.aborted) {
                    const idx = nextIndex++;
                    let buf = await fetchSegment(idx);
                    if (cancelCtx.aborted) return;

                    rawSegments[idx] = buf;

                    if (!isFmp4) {
                        while (rawSegments[demuxCursor]) {
                            tsExtractor.pushSegment(rawSegments[demuxCursor]);
                            tsExtractor.endSegment(usedDurations[demuxCursor]);
                            rawSegments[demuxCursor] = null;
                            demuxCursor++;
                        }
                    }

                    completed++;
                    const pct = Math.round((completed / segments.length) * 100);
                    if (pct !== lastRenderedPct) {
                        lastRenderedPct = pct;
                        setStatus(`${pct}%`);
                    }
                }
            }

            const remaining = segments.length - 1;
            if (remaining > 0) {
                const workerCount = Math.min(MAX_CONCURRENCY, remaining);
                const workers = Array.from({ length: workerCount }, () => worker());
                await Promise.all(workers);
            }

            if (cancelCtx.aborted) throw createAbortError();

            setStatus('M4A...');
            let m4aBlob;

            if (isFmp4) {
                const initBuf = await fetchWithRetry(initSegmentUrl, 'arraybuffer', cancelCtx);
                if (cancelCtx.aborted) throw createAbortError();
                const fullBuffer = mergeBuffersFast(initBuf, rawSegments);
                m4aBlob = extractAudioFromMp4(fullBuffer, trim);
            } else {
                m4aBlob = tsExtractor.finish(trim);
            }

            triggerBrowserSave(m4aBlob, `${getSafeTitle(video)}${cutTag(cut)}.m4a`, ownerDoc);

            // Laporan bila ada bagian yang tidak berisi audio
            if (tsExtractor && tsExtractor.paddedSeconds() >= 1) {
                return `Selesai, ${fmtClock(Math.round(tsExtractor.paddedSeconds()))} diisi hening (${tsExtractor.emptySegments} segmen kosong)`;
            }
            return null;
        } catch (err) {
            if (cancelCtx.aborted || err?.name === 'AbortError') return null;
            try { GM_setClipboard(m3u8Url); } catch (_) {}
            log('hls error', err);
            return `Gagal: ${err.message} (link m3u8 disalin)`;
        } finally {
            rawSegments.length = 0;
        }
    }

    function parseMp4AudioTables(arrayBuffer) {
        const bytes = new Uint8Array(arrayBuffer);
        const view = new DataView(arrayBuffer);
        const totalLen = bytes.byteLength;

        const readType = (off) => String.fromCharCode(
            bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]
        );

        const iterBoxes = (start, end, cb) => {
            let p = start;
            while (p + 8 <= end) {
                let sz = view.getUint32(p, false);
                const type = readType(p + 4);
                let hdr = 8;
                if (sz === 1 && p + 16 <= end) {
                    sz = Number(view.getBigUint64(p + 8, false));
                    hdr = 16;
                } else if (sz === 0) {
                    sz = end - p;
                }
                if (sz < hdr || p + sz > end) break;
                cb(type, p, p + hdr, p + sz);
                p += sz;
            }
        };

        let audioTrackId = -1;
        let sampleRate = 44100;
        let channelCount = 2;
        let asc = null;
        let stts = [];
        let stsc = [];
        let stsz = [];
        let stco = [];

        iterBoxes(0, totalLen, (type, _, bodyStart, boxEnd) => {
            if (type === 'moov') {
                iterBoxes(bodyStart, boxEnd, (mType, __, mBody, mEnd) => {
                    if (mType === 'trak') {
                        let trakId = -1;
                        let isSound = false;
                        let tRate = 44100;
                        let tChan = 2;
                        let tAsc = null;
                        const tStts = [];
                        const tStsc = [];
                        const tStsz = [];
                        const tStco = [];

                        iterBoxes(mBody, mEnd, (tType, ___, tBody, tEnd) => {
                            if (tType === 'tkhd') {
                                const ver = bytes[tBody];
                                trakId = view.getUint32(tBody + (ver === 1 ? 20 : 12), false);
                            } else if (tType === 'mdia') {
                                iterBoxes(tBody, tEnd, (mdType, ____, mdBody, mdEnd) => {
                                    if (mdType === 'mdhd') {
                                        const ver = bytes[mdBody];
                                        tRate = view.getUint32(mdBody + (ver === 1 ? 20 : 12), false) || 44100;
                                    } else if (mdType === 'hdlr') {
                                        if (readType(mdBody + 8) === 'soun') isSound = true;
                                    } else if (mdType === 'minf') {
                                        iterBoxes(mdBody, mdEnd, (miType, _____, miBody, miEnd) => {
                                            if (miType === 'stbl') {
                                                iterBoxes(miBody, miEnd, (sbType, ______, sbBody, sbEnd) => {
                                                    if (sbType === 'stsd') {
                                                        iterBoxes(sbBody + 8, sbEnd, (entryType, _______, eBody, eEnd) => {
                                                            if (entryType === 'mp4a') {
                                                                tChan = view.getUint16(eBody + 16, false) || 2;
                                                                iterBoxes(eBody + 28, eEnd, (subType, ________, subBody, subEnd) => {
                                                                    if (subType === 'esds') {
                                                                        for (let k = subBody + 4; k + 2 < subEnd; k++) {
                                                                            if (bytes[k] === 0x05) {
                                                                                let dLen = 0;
                                                                                let ptr = k + 1;
                                                                                while (ptr < subEnd) {
                                                                                    const b = bytes[ptr++];
                                                                                    dLen = (dLen << 7) | (b & 0x7f);
                                                                                    if ((b & 0x80) === 0) break;
                                                                                }
                                                                                if (ptr + dLen <= subEnd && dLen >= 2) {
                                                                                    tAsc = bytes.slice(ptr, ptr + dLen);
                                                                                    break;
                                                                                }
                                                                            }
                                                                        }
                                                                    }
                                                                });
                                                            }
                                                        });
                                                    } else if (sbType === 'stts') {
                                                        const count = view.getUint32(sbBody + 4, false);
                                                        for (let i = 0; i < count; i++) {
                                                            tStts.push({
                                                                count: view.getUint32(sbBody + 8 + i * 8, false),
                                                                delta: view.getUint32(sbBody + 12 + i * 8, false)
                                                            });
                                                        }
                                                    } else if (sbType === 'stsc') {
                                                        const count = view.getUint32(sbBody + 4, false);
                                                        for (let i = 0; i < count; i++) {
                                                            tStsc.push({
                                                                firstChunk: view.getUint32(sbBody + 8 + i * 12, false),
                                                                samplesPerChunk: view.getUint32(sbBody + 12 + i * 12, false)
                                                            });
                                                        }
                                                    } else if (sbType === 'stsz') {
                                                        const fixedSz = view.getUint32(sbBody + 4, false);
                                                        const count = view.getUint32(sbBody + 8, false);
                                                        for (let i = 0; i < count; i++) {
                                                            tStsz.push(fixedSz || view.getUint32(sbBody + 12 + i * 4, false));
                                                        }
                                                    } else if (sbType === 'stco') {
                                                        const count = view.getUint32(sbBody + 4, false);
                                                        for (let i = 0; i < count; i++) {
                                                            tStco.push(view.getUint32(sbBody + 8 + i * 4, false));
                                                        }
                                                    } else if (sbType === 'co64') {
                                                        const count = view.getUint32(sbBody + 4, false);
                                                        for (let i = 0; i < count; i++) {
                                                            tStco.push(Number(view.getBigUint64(sbBody + 8 + i * 8, false)));
                                                        }
                                                    }
                                                });
                                            }
                                        });
                                    }
                                });
                            }
                        });

                        if (isSound) {
                            audioTrackId = trakId;
                            sampleRate = tRate;
                            channelCount = tChan;
                            asc = tAsc;
                            stts = tStts;
                            stsc = tStsc;
                            stsz = tStsz;
                            stco = tStco;
                        }
                    }
                });
            }
        });

        return { sampleRate, channelCount, asc, stts, stsc, stsz, stco };
    }

    // ------------------------------------------------------------------
    // MP4 cepat (dioptimasi untuk WARP: fast-tail moov + 1MB coalescing + cache)
    // ------------------------------------------------------------------
    const RANGE_CONCURRENCY = 4;
    const RANGE_GAP_BYTES = 1024 * 1024;
    const RANGE_MAX_REQ_BYTES = 16 * 1024 * 1024;
    const moovTableCache = new Map();

    function gmRange(url, start, end, cancelCtx) {
        return new Promise((resolve, reject) => {
            if (cancelCtx.aborted) return reject(createAbortError());
            let req = null;
            const done = () => { if (req) cancelCtx.gmRequests.delete(req); };
            req = GM_xmlhttpRequest({
                method: 'GET',
                url,
                responseType: 'arraybuffer',
                timeout: 45000,
                headers: { Referer: cancelCtx.referer || location.href, Range: `bytes=${start}-${end}` },
                onload: (res) => {
                    done();
                    if (cancelCtx.aborted) return reject(createAbortError());
                    if ((res.status === 206 || res.status === 200) && res.response) {
                        if (res.status === 200 && start > 0) {
                            const err = new Error('NoRange');
                            err.status = 200;
                            return reject(err);
                        }
                        let totalSize = null;
                        const m = (res.responseHeaders || '').match(/content-range:\s*bytes\s+\d+-\d+\/(\d+)/i);
                        if (m) totalSize = parseInt(m[1], 10);
                        return resolve({ buffer: res.response, totalSize });
                    }
                    const err = new Error(`HTTP ${res.status}`);
                    err.status = res.status;
                    reject(err);
                },
                onerror: () => { done(); reject(cancelCtx.aborted ? createAbortError() : new Error('Network error')); },
                ontimeout: () => { done(); reject(new Error('Request timeout')); },
                onabort: () => { done(); reject(createAbortError()); }
            });
            if (req) cancelCtx.gmRequests.add(req);
        });
    }

    async function gmRangeRetry(url, start, end, cancelCtx) {
        let lastErr;
        for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
            if (cancelCtx.aborted) throw createAbortError();
            try {
                return await gmRange(url, start, end, cancelCtx);
            } catch (err) {
                if (cancelCtx.aborted || err?.name === 'AbortError' || err?.message === 'NoRange') throw err;
                lastErr = err;
                await new Promise(r => setTimeout(r, 250 * (attempt + 1)));
            }
        }
        throw lastErr;
    }

    function findBoxInBuffer(buf, targetType) {
        const dv = new DataView(buf);
        const bytes = new Uint8Array(buf);
        let p = 0;
        while (p + 8 <= bytes.length) {
            let sz = dv.getUint32(p, false);
            const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
            let hdr = 8;
            if (sz === 1 && p + 16 <= bytes.length) {
                sz = Number(dv.getBigUint64(p + 8, false));
                hdr = 16;
            }
            if (sz < hdr) break;
            if (type === targetType) return { offset: p, size: sz };
            p += sz;
        }
        return null;
    }

    async function fetchMoovBox(url, cancelCtx) {
        const headRes = await gmRangeRetry(url, 0, 131071, cancelCtx);
        const headHit = findBoxInBuffer(headRes.buffer, 'moov');
        if (headHit) {
            if (headHit.offset + headHit.size <= headRes.buffer.byteLength) {
                return headRes.buffer.slice(headHit.offset, headHit.offset + headHit.size);
            }
            if (headHit.size <= 256 * 1024 * 1024) {
                const full = await gmRangeRetry(url, headHit.offset, headHit.offset + headHit.size - 1, cancelCtx);
                return full.buffer;
            }
        }

        const total = headRes.totalSize;
        if (total && total > 131072) {
            const tailStart = Math.max(0, total - 524288);
            const tailRes = await gmRangeRetry(url, tailStart, total - 1, cancelCtx);
            const tailBytes = new Uint8Array(tailRes.buffer);
            for (let i = tailBytes.length - 8; i >= 4; i--) {
                if (tailBytes[i] === 0x6d && tailBytes[i + 1] === 0x6f &&
                    tailBytes[i + 2] === 0x6f && tailBytes[i + 3] === 0x76) {
                    const boxStart = i - 4;
                    const sz = new DataView(tailRes.buffer).getUint32(boxStart, false);
                    if (sz >= 8 && tailStart + boxStart + sz === total) {
                        return tailRes.buffer.slice(boxStart, boxStart + sz);
                    }
                }
            }
        }

        let p = 0;
        for (let hop = 0; hop < 32; hop++) {
            let hdrRes;
            try {
                hdrRes = await gmRangeRetry(url, p, p + 15, cancelCtx);
            } catch (err) {
                if (err?.status === 416) return null;
                throw err;
            }
            const hdrBuf = hdrRes.buffer;
            if (hdrBuf.byteLength < 8) return null;
            const dv = new DataView(hdrBuf);
            let size = dv.getUint32(0, false);
            const type = String.fromCharCode(...new Uint8Array(hdrBuf, 4, 4));
            if (size === 1 && hdrBuf.byteLength >= 16) size = Number(dv.getBigUint64(8, false));
            if (size < 8) return null;
            if (type === 'moov') {
                if (size > 256 * 1024 * 1024) return null;
                const full = await gmRangeRetry(url, p, p + size - 1, cancelCtx);
                return full.buffer;
            }
            p += size;
        }
        return null;
    }

    function planAudioRanges(t, s0 = 0, s1 = Infinity) {
        const chunks = [];
        let sampleIdx = 0;
        for (let c = 0; c < t.stco.length && sampleIdx < t.stsz.length; c++) {
            const chunkNum = c + 1;
            let spc = 1;
            for (let s = 0; s < t.stsc.length; s++) {
                if (t.stsc[s].firstChunk <= chunkNum) spc = t.stsc[s].samplesPerChunk;
                else break;
            }
            const count = Math.min(spc, t.stsz.length - sampleIdx);
            let size = 0;
            for (let k = 0; k < count; k++) size += t.stsz[sampleIdx + k];
            if (sampleIdx + count > s0 && sampleIdx < s1) chunks.push({ offset: t.stco[c], size, first: sampleIdx, count });
            sampleIdx += count;
        }

        const groups = [];
        let cur = null;
        for (const ch of chunks) {
            const chEnd = ch.offset + ch.size;
            if (cur && ch.offset >= cur.end && ch.offset - cur.end <= RANGE_GAP_BYTES &&
                chEnd - cur.start <= RANGE_MAX_REQ_BYTES) {
                cur.end = chEnd;
                cur.chunks.push(ch);
            } else {
                cur = { start: ch.offset, end: chEnd, chunks: [ch] };
                groups.push(cur);
            }
        }
        return groups;
    }

    async function downloadMp4AudioByRanges(url, setStatus, cancelCtx, video, cut) {
        let t = moovTableCache.get(url);
        if (!t) {
            setStatus('Scan...');
            let moovBuf;
            try {
                moovBuf = await fetchMoovBox(url, cancelCtx);
            } catch (err) {
                if (cancelCtx.aborted || err?.name === 'AbortError') throw err;
                log('range probe failed', err && err.message);
                return null;
            }
            if (!moovBuf) return null;

            t = parseMp4AudioTables(moovBuf);
            if (!t.stsz.length || !t.stco.length || !t.asc) return null;
            moovTableCache.set(url, t);
        }

        const expandedDur = [];
        for (const item of t.stts) for (let i = 0; i < item.count; i++) expandedDur.push(item.delta);

        const nSamples = t.stsz.length;
        let s0 = 0;
        let s1 = nSamples;
        if (cut) {
            const startU = cut.start * t.sampleRate;
            const endU = cut.end == null ? Infinity : cut.end * t.sampleRate;
            let acc = 0;
            s0 = -1;
            for (let i = 0; i < nSamples; i++) {
                const d = expandedDur[i] || 1024;
                if (acc >= endU) { s1 = i; break; }
                if (s0 < 0 && acc + d > startU) s0 = i;
                acc += d;
            }
            if (s0 < 0 || s0 >= s1) throw new Error('Rentang waktu di luar durasi audio');
        }

        const groups = planAudioRanges(t, s0, s1);
        const totalBytes = groups.reduce((a, g) => a + (g.end - g.start), 0);
        log('range plan', groups.length, 'requests,', totalBytes, 'bytes');

        const frames = new Array(t.stsz.length);
        let doneBytes = 0;
        let nextGroup = 0;
        let lastPct = -1;

        async function worker() {
            while (!cancelCtx.aborted) {
                const gi = nextGroup++;
                if (gi >= groups.length) return;
                const g = groups[gi];
                const res = await gmRangeRetry(url, g.start, g.end - 1, cancelCtx);
                if (cancelCtx.aborted) return;
                const bytes = new Uint8Array(res.buffer);
                for (const ch of g.chunks) {
                    let off = ch.offset - g.start;
                    for (let k = 0; k < ch.count; k++) {
                        const sz = t.stsz[ch.first + k];
                        if (off + sz > bytes.byteLength) throw new Error('Data audio terpotong');
                        frames[ch.first + k] = bytes.slice(off, off + sz);
                        off += sz;
                    }
                }
                doneBytes += g.end - g.start;
                const pct = Math.min(100, Math.round((doneBytes / totalBytes) * 100));
                if (pct !== lastPct) { lastPct = pct; setStatus(`${pct}%`); }
            }
        }

        const n = Math.min(RANGE_CONCURRENCY, groups.length);
        await Promise.all(Array.from({ length: n }, () => worker()));
        if (cancelCtx.aborted) throw createAbortError();

        for (let i = s0; i < s1; i++) {
            if (!frames[i]) throw new Error('Frame audio tidak lengkap');
        }
        setStatus('M4A...');
        const selFrames = frames.slice(s0, s1);
        const durations = selFrames.map((_, i) => expandedDur[s0 + i] || 1024);
        return buildM4aBlob(selFrames, {
            sampleRate: t.sampleRate,
            channelCount: t.channelCount,
            audioSpecificConfig: t.asc,
            sampleDurations: durations
        });
    }

    function gmDownloadBuffer(url, setStatus, cancelCtx) {
        return new Promise((resolve, reject) => {
            if (cancelCtx.aborted) return reject(createAbortError());
            let req = null;
            let lastLabel = '';
            const done = () => { if (req) cancelCtx.gmRequests.delete(req); };
            setStatus('0%');
            req = GM_xmlhttpRequest({
                method: 'GET',
                url,
                responseType: 'arraybuffer',
                timeout: 0,
                headers: { Referer: cancelCtx.referer || location.href },
                onprogress: (e) => {
                    if (cancelCtx.aborted || !e) return;
                    const label = e.total > 0
                        ? `${Math.round((e.loaded / e.total) * 100)}%`
                        : `${Math.floor((e.loaded || 0) / 1048576)} MB`;
                    if (label !== lastLabel) { lastLabel = label; setStatus(label); }
                },
                onload: (res) => {
                    done();
                    if (cancelCtx.aborted) return reject(createAbortError());
                    if (res.status >= 200 && res.status < 300 && res.response) resolve(res.response);
                    else reject(new Error(`HTTP ${res.status}`));
                },
                onerror: () => { done(); reject(cancelCtx.aborted ? createAbortError() : new Error('Network error')); },
                ontimeout: () => { done(); reject(new Error('Request timeout')); },
                onabort: () => { done(); reject(createAbortError()); }
            });
            if (req) cancelCtx.gmRequests.add(req);
        });
    }

    // ------------------------------------------------------------------
    // Unduh file langsung (.mp4 / .m4a) -> .m4a
    // ------------------------------------------------------------------
    async function downloadDirectAsM4a(mediaUrl, setStatus, cancelCtx, ownerDoc, video, cut) {
        try {
            if (/\.m4a(\?|$)/i.test(mediaUrl) && !cut) {
                await new Promise((resolve) => {
                    setStatus('0%');
                    const handle = GM_download({
                        url: mediaUrl,
                        name: `${getSafeTitle(video)}${cutTag(cut)}.m4a`,
                        headers: { Referer: cancelCtx?.referer || location.href },
                        onprogress: (e) => {
                            if (cancelCtx.aborted) return;
                            if (e && e.total > 0) {
                                setStatus(`${Math.round((e.loaded / e.total) * 100)}%`);
                            } else {
                                setStatus('...');
                            }
                        },
                        onload: () => resolve(),
                        onerror: () => {
                            if (!cancelCtx.aborted) window.open(mediaUrl, '_blank');
                            resolve();
                        }
                    });
                    cancelCtx.downloadHandle = handle;
                });
                return null;
            }

            try {
                const fast = await downloadMp4AudioByRanges(mediaUrl, setStatus, cancelCtx, video, cut);
                if (cancelCtx.aborted) return null;
                if (fast) {
                    triggerBrowserSave(fast, `${getSafeTitle(video)}${cutTag(cut)}.m4a`, ownerDoc);
                    return null;
                }
            } catch (err) {
                if (cancelCtx.aborted || err?.name === 'AbortError') return null;
                log('jalur cepat gagal, fallback unduh penuh:', err && err.message);
            }

            setStatus('0%');
            const buf = await gmDownloadBuffer(mediaUrl, setStatus, cancelCtx);
            if (cancelCtx.aborted) return null;

            setStatus('M4A...');
            const m4aBlob = extractAudioFromMp4(buf, cut
                ? { skipSec: cut.start, takeSec: cut.end == null ? null : cut.end - cut.start }
                : null);
            triggerBrowserSave(m4aBlob, `${getSafeTitle(video)}${cutTag(cut)}.m4a`, ownerDoc);
            return null;
        } catch (err) {
            if (cancelCtx.aborted || err?.name === 'AbortError') return null;
            log('direct error', err);
            return `Gagal: ${err.message}`;
        }
    }

    // ------------------------------------------------------------------
    // Pilih sumber media TERBARU untuk video/blok yang sedang aktif
    // ------------------------------------------------------------------
    function findVideoFor(container) {
        const doc = container?.ownerDocument || document;
        return container?.querySelector?.('video') || doc.querySelector('video');
    }

    function getBestMediaUrl(container) {
        const doc = container?.ownerDocument || document;
        const win = doc.defaultView || window;
        setupPerformanceCapture(win);

        const video = findVideoFor(container);
        if (video) {
            const directSrc = video.currentSrc || video.src;
            if (directSrc && /^https?:/i.test(directSrc)) return directSrc;
            const sourceEl = video.querySelector('source[src]');
            if (sourceEl && /^https?:/i.test(sourceEl.src)) return sourceEl.src;
        }

        for (let i = captured.length - 1; i >= 0; i--) {
            if (playableRegex.test(captured[i].url)) return captured[i].url;
        }
        return null;
    }

    // ------------------------------------------------------------------
    // Tombol Download + Cancel (tanpa alert; status tampil di tombol)
    // ------------------------------------------------------------------
    function parseTime(str) {
        const t = String(str || '').trim();
        if (!t) return null;
        if (!/^\d+(?::\d{1,2}){0,2}(\.\d+)?$/.test(t)) return NaN;
        let sec = 0;
        for (const p of t.split(':')) sec = sec * 60 + parseFloat(p);
        return sec;
    }

    function fmtClock(sec) {
        sec = Math.max(0, Math.floor(sec));
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const x = sec % 60;
        const mm = String(m).padStart(2, '0');
        const ss = String(x).padStart(2, '0');
        return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
    }

    function createCutPanel(doc, video, onSubmit, onClose) {
        const panel = doc.createElement('div');
        panel.className = 'vm-m4a-cut-panel';
        setImp(panel, {
            position: 'absolute', right: '12px', bottom: '64px', 'z-index': '2147483647',
            background: 'rgba(20,20,24,0.97)', color: '#fff', padding: '12px',
            'border-radius': '10px', 'box-shadow': '0 4px 18px rgba(0,0,0,0.6)',
            'font-family': 'system-ui, sans-serif', 'font-size': '12px', width: '260px',
            'box-sizing': 'border-box', 'text-align': 'left', 'line-height': '1.35',
            visibility: 'visible', opacity: '1', 'pointer-events': 'auto'
        });
        ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'touchstart'].forEach(ev => {
            panel.addEventListener(ev, (e) => e.stopPropagation());
        });

        const mk = (tag, styles, text) => {
            const el = doc.createElement(tag);
            if (styles) setImp(el, styles);
            if (text != null) el.textContent = text;
            return el;
        };
        const btnStyle = {
            padding: '6px 10px', border: 'none', 'border-radius': '6px', color: '#fff',
            'font-size': '12px', 'font-weight': 'bold', cursor: 'pointer', 'pointer-events': 'auto'
        };

        const head = mk('div', { display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', 'margin-bottom': '6px' });
        head.appendChild(mk('strong', { 'font-size': '13px' }, '✂ Potong audio'));
        const closeBtn = mk('button', Object.assign({}, btnStyle, { background: 'transparent', padding: '2px 6px' }), '✕');
        closeBtn.type = 'button';
        closeBtn.addEventListener('click', (e) => { e.preventDefault(); onClose(); });
        head.appendChild(closeBtn);
        panel.appendChild(head);

        const dur = video && isFinite(video.duration) && video.duration > 0 ? video.duration : null;
        panel.appendChild(mk('div', { color: '#aaa', 'margin-bottom': '8px' },
            dur ? `Durasi: ${fmtClock(dur)}  •  format j:mm:ss atau mm:ss` : 'Format: j:mm:ss atau mm:ss'));

        const makeRow = (label, placeholder, getNow) => {
            const row = mk('div', { display: 'flex', 'align-items': 'center', gap: '6px', 'margin-bottom': '6px' });
            row.appendChild(mk('span', { width: '48px' }, label));
            const input = mk('input', {
                flex: '1', 'min-width': '0', padding: '5px 6px', background: '#111', color: '#fff',
                border: '1px solid #555', 'border-radius': '5px', 'font-size': '12px', 'pointer-events': 'auto'
            });
            input.type = 'text';
            input.placeholder = placeholder;
            input.autocomplete = 'off';
            ['keydown', 'keyup', 'keypress'].forEach(ev => input.addEventListener(ev, (e) => e.stopPropagation()));
            const nowBtn = mk('button', Object.assign({}, btnStyle, { background: '#444', padding: '5px 7px' }), '⏱');
            nowBtn.type = 'button';
            nowBtn.title = 'Isi dengan posisi pemutar saat ini';
            nowBtn.addEventListener('click', (e) => {
                e.preventDefault();
                const v = getNow();
                if (v != null && isFinite(v)) input.value = fmtClock(v);
            });
            row.appendChild(input);
            row.appendChild(nowBtn);
            panel.appendChild(row);
            return input;
        };

        const startInput = makeRow('Mulai', '0:00', () => video && video.currentTime);
        const endInput = makeRow('Selesai', dur ? fmtClock(dur) : 'akhir', () => video && video.currentTime);

        const msg = mk('div', { color: '#ff8a80', 'min-height': '14px', 'margin-bottom': '6px' }, '');
        panel.appendChild(msg);

        const actions = mk('div', { display: 'flex', gap: '6px' });
        const goBtn = mk('button', Object.assign({}, btnStyle, { background: 'rgba(233,30,99,0.95)', flex: '1' }), 'Unduh potongan');
        goBtn.type = 'button';
        const allBtn = mk('button', Object.assign({}, btnStyle, { background: '#555' }), 'Semua');
        allBtn.type = 'button';
        actions.appendChild(goBtn);
        actions.appendChild(allBtn);
        panel.appendChild(actions);

        allBtn.addEventListener('click', (e) => { e.preventDefault(); onSubmit(null); });
        goBtn.addEventListener('click', (e) => {
            e.preventDefault();
            const a = parseTime(startInput.value);
            const b = parseTime(endInput.value);
            if (Number.isNaN(a) || Number.isNaN(b)) { msg.textContent = 'Format waktu salah. Contoh: 1:05:30 atau 12:40'; return; }
            const start = a == null ? 0 : a;
            let end = b;
            if (end != null && end <= start) { msg.textContent = 'Waktu selesai harus lebih besar dari mulai.'; return; }
            if (dur && start >= dur) { msg.textContent = 'Waktu mulai melebihi durasi.'; return; }
            if (dur && end != null && end >= dur) end = null;
            onSubmit(start === 0 && end == null ? null : { start, end });
        });

        return panel;
    }

    function bindButtonControls(btn, cancelBtn, getContainer) {
        const doc = btn.ownerDocument || document;
        const originalNodes = Array.from(btn.childNodes);
        let activeCancel = null;
        let restoreTimer = null;
        let panelEl = null;

        const restore = () => { btn.replaceChildren(...originalNodes); };

        const setStatus = (text) => {
            clearTimeout(restoreTimer);
            const span = doc.createElement('span');
            setImp(span, {
                'font-size': '11px',
                'font-weight': 'bold',
                'padding': '0 4px',
                'white-space': 'nowrap'
            });
            span.textContent = text;
            btn.replaceChildren(span);
        };

        const flash = (text, ms = 1800) => {
            setStatus(text);
            restoreTimer = setTimeout(() => { if (!activeCancel) restore(); }, ms);
        };

        const closePanel = () => {
            if (panelEl) { try { panelEl.remove(); } catch (_) {} panelEl = null; }
        };

        cancelBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (activeCancel) activeCancel();
        });

        async function startDownload(cut) {
            closePanel();
            if (activeCancel) return;

            const container = getContainer();
            const ownerDoc = container?.ownerDocument || document;
            const video = findVideoFor(container);
            const mediaUrl = getBestMediaUrl(container);
            if (!mediaUrl) {
                flash('Play dulu', 2200);
                return;
            }
            log('download', mediaUrl, cut);

            let refererUrl = location.href;
            try {
                const frameHref = ownerDoc.defaultView?.location?.href;
                if (frameHref && frameHref.startsWith('http')) {
                    refererUrl = frameHref;
                }
            } catch (_) {}

            const cancelCtx = {
                aborted: false,
                forceGm: false,
                referer: refererUrl,
                gmRequests: new Set(),
                abortControllers: new Set(),
                downloadHandle: null,
                abort() {
                    if (this.aborted) return;
                    this.aborted = true;
                    for (const ctrl of this.abortControllers) {
                        try { ctrl.abort(); } catch (_) {}
                    }
                    this.abortControllers.clear();
                    for (const req of this.gmRequests) {
                        try { req.abort(); } catch (_) {}
                    }
                    this.gmRequests.clear();
                    if (this.downloadHandle && typeof this.downloadHandle.abort === 'function') {
                        try { this.downloadHandle.abort(); } catch (_) {}
                    }
                }
            };

            activeCancel = () => cancelCtx.abort();
            showEl(cancelBtn);

            let errMsg = null;
            try {
                if (/\.m3u8(\?|$)/i.test(mediaUrl)) {
                    errMsg = await downloadHlsAsM4a(mediaUrl, setStatus, cancelCtx, ownerDoc, video, cut);
                } else {
                    errMsg = await downloadDirectAsM4a(mediaUrl, setStatus, cancelCtx, ownerDoc, video, cut);
                }
            } finally {
                const wasAborted = cancelCtx.aborted;
                activeCancel = null;
                hideEl(cancelBtn);

                if (wasAborted) {
                    flash('Batal', 900);
                } else if (errMsg) {
                    flash(errMsg, 4500);
                } else {
                    restore();
                }
            }
        }

        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (activeCancel) return;

            if (panelEl && panelEl.isConnected) { closePanel(); return; }

            const container = getContainer();
            if (!container) return;
            const video = findVideoFor(container);
            panelEl = createCutPanel(container.ownerDocument || document, video, startDownload, closePanel);
            const win = (container.ownerDocument || document).defaultView || window;
            try {
                if (win.getComputedStyle(container).position === 'static') setImp(container, { position: 'relative' });
            } catch (_) {}
            container.appendChild(panelEl);
        });
    }

    // ------------------------------------------------------------------
    // Penempatan tombol
    // ------------------------------------------------------------------
    function getPlayerContainer(video) {
        const doc = video.ownerDocument || document;
        const knownWrapper = video.closest(
            '.plyr, .video-js, .jwplayer, .dplayer, .art-video-player, .fp-player, .fluid_video_wrapper, [data-player]'
        );
        if (knownWrapper) return knownWrapper;

        let candidate = video.parentElement;
        let current = candidate;
        for (let depth = 0; depth < 3 && current && current !== doc.body && current !== doc.documentElement; depth++) {
            const cls = (typeof current.className === 'string' ? current.className : '').toLowerCase();
            const id = (current.id || '').toLowerCase();
            if (/(player|video|media|embed|stream)/.test(cls + ' ' + id)) {
                candidate = current;
            }
            current = current.parentElement;
        }
        return candidate;
    }

    function injectPlyrButton(controlsBar) {
        if (!controlsBar || !controlsBar.isConnected) return;
        if (controlsBar.querySelector('.vm-m4a-plyr-btn')) return;

        const doc = controlsBar.ownerDocument || document;
        const plyrRoot = controlsBar.closest('.plyr') || controlsBar.parentElement;
        if (plyrRoot) {
            plyrRoot.querySelectorAll('.vm-m4a-float-wrap').forEach(el => el.remove());
        }

        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'plyr__controls__item plyr__control vm-m4a-plyr-btn vm-m4a-btn';
        btn.setAttribute('aria-label', 'M4A');
        btn.title = 'Simpan audio (.m4a)';
        setImp(btn, FORCE_VISIBLE);
        btn.appendChild(makeIcon(doc, ICON_DOWNLOAD, 18));

        const cancelBtn = doc.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'plyr__controls__item plyr__control vm-m4a-plyr-cancel vm-m4a-btn';
        cancelBtn.setAttribute('aria-label', 'Batal');
        cancelBtn.title = 'Batalkan';
        setImp(cancelBtn, Object.assign({}, FORCE_VISIBLE, { color: '#ff5252' }));
        cancelBtn.appendChild(makeIcon(doc, ICON_CLOSE, 16));
        hideEl(cancelBtn);

        const settingsBtn = controlsBar.querySelector('[data-plyr="settings"]');
        if (settingsBtn && settingsBtn.parentNode === controlsBar) {
            controlsBar.insertBefore(btn, settingsBtn);
            controlsBar.insertBefore(cancelBtn, settingsBtn);
        } else {
            controlsBar.appendChild(btn);
            controlsBar.appendChild(cancelBtn);
        }

        bindButtonControls(btn, cancelBtn, () => plyrRoot);
        log('plyr button injected');
    }

    function injectFallbackButton(video) {
        if (!video || !video.isConnected) return;

        const plyrRoot = video.closest('.plyr');
        if (plyrRoot && plyrRoot.querySelector('.plyr__controls .vm-m4a-plyr-btn')) {
            return;
        }

        const container = getPlayerContainer(video);
        if (!container || !container.isConnected) return;

        if (container.querySelector(':scope > .vm-m4a-float-wrap')) {
            return;
        }

        const doc = container.ownerDocument || document;

        const wrapper = doc.createElement('div');
        wrapper.className = 'vm-m4a-float-wrap';
        setImp(wrapper, {
            position: 'absolute',
            top: '12px',
            right: '12px',
            'z-index': '2147483647',
            display: 'flex',
            'align-items': 'center',
            gap: '6px',
            visibility: 'visible',
            opacity: '1',
            'pointer-events': 'auto'
        });

        const baseBtnStyle = {
            padding: '6px 12px',
            color: '#fff',
            border: 'none',
            'border-radius': '6px',
            'font-size': '12px',
            'font-weight': 'bold',
            cursor: 'pointer',
            'box-shadow': '0 2px 6px rgba(0,0,0,0.35)',
            visibility: 'visible',
            opacity: '1',
            'pointer-events': 'auto'
        };

        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'vm-m4a-btn';
        btn.textContent = '⬇ M4A';
        setImp(btn, Object.assign({}, baseBtnStyle, { background: 'rgba(233, 30, 99, 0.92)' }));

        const cancelBtn = doc.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'vm-m4a-btn';
        cancelBtn.textContent = '✕ Batal';
        cancelBtn.title = 'Batalkan Download';
        setImp(cancelBtn, Object.assign({}, baseBtnStyle, { background: 'rgba(211, 47, 47, 0.95)', padding: '6px 10px' }));
        hideEl(cancelBtn);

        wrapper.appendChild(btn);
        wrapper.appendChild(cancelBtn);

        const win = doc.defaultView || window;
        if (win.getComputedStyle(container).position === 'static') {
            setImp(container, { position: 'relative' });
        }
        container.appendChild(wrapper);

        bindButtonControls(btn, cancelBtn, () => container);
        syncFullscreenVisibility(doc);
        log('fallback button injected');
    }

    // ------------------------------------------------------------------
    // Pemindaian mendalam: Shadow DOM + iframe (same-origin / sandbox)
    // ------------------------------------------------------------------
    function tryInspectIframe(iframe) {
        try {
            relaxIframeSandbox(iframe);
            const childWin = iframe.contentWindow;
            const childDoc = iframe.contentDocument;
            if (childWin) {
                hookNetwork(childWin);
                setupPerformanceCapture(childWin);
            }
            if (childDoc) {
                observeDocument(childDoc);
            }
        } catch (_) {}
    }

    function handleIframe(el) {
        relaxIframeSandbox(el);
        try {
            if (!el.__vmM4aLoadHooked) {
                el.__vmM4aLoadHooked = true;
                el.addEventListener('load', () => {
                    tryInspectIframe(el);
                    scheduleRapidScans(document);
                });
            }
        } catch (_) {}
        tryInspectIframe(el);
    }

    function collectDeep(root, out, depth) {
        if (!root || depth > 8) return out;
        try {
            root.querySelectorAll('.plyr__controls').forEach(e => out.controls.push(e));
            root.querySelectorAll('video').forEach(e => out.videos.push(e));
            root.querySelectorAll('*').forEach(el => {
                try {
                    if (el.shadowRoot) collectDeep(el.shadowRoot, out, depth + 1);
                    if (el.tagName === 'IFRAME') {
                        handleIframe(el);
                        let d = null;
                        try { d = el.contentDocument; } catch (_) {}
                        if (d) {
                            syncFullscreenVisibility(d);
                            collectDeep(d, out, depth + 1);
                        }
                    }
                } catch (_) {}
            });
        } catch (_) {}
        return out;
    }

    function scanPlayers(targetDoc = document) {
        const found = collectDeep(targetDoc, { controls: [], videos: [] }, 0);
        found.controls.forEach(el => safe(() => injectPlyrButton(el)));
        found.videos.forEach(el => safe(() => injectFallbackButton(el)));
        syncFullscreenVisibility(targetDoc);
    }

    function scheduleScan(doc) {
        if (doc.__vmM4aScanPending) return;
        doc.__vmM4aScanPending = true;
        setTimeout(() => {
            doc.__vmM4aScanPending = false;
            safe(() => scanPlayers(doc));
        }, 150);
    }

    function scheduleRapidScans(doc) {
        [100, 350, 800, 1500, 2500, 4000].forEach(delay => {
            setTimeout(() => safe(() => scanPlayers(doc)), delay);
        });
    }

    function observeDocument(doc) {
        try {
            if (!doc) return;
            const rootEl = doc.documentElement;
            if (!rootEl) return;

            if (doc.__vmM4aRoot === rootEl) return;
            doc.__vmM4aRoot = rootEl;

            if (doc.__vmM4aObserver) {
                try { doc.__vmM4aObserver.disconnect(); } catch (_) {}
            }

            const observer = new MutationObserver(() => scheduleScan(doc));
            observer.observe(rootEl, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class', 'src', 'srcdoc', 'sandbox', 'aria-selected', 'hidden']
            });
            doc.__vmM4aObserver = observer;

            if (!doc.__vmM4aHandler) {
                doc.__vmM4aHandler = () => scheduleRapidScans(doc);
            }
            const h = doc.__vmM4aHandler;
            doc.addEventListener('click', h, true);
            ['loadstart', 'loadedmetadata', 'emptied', 'durationchange', 'play', 'playing'].forEach(evt => {
                doc.addEventListener(evt, h, true);
            });

            const onFsChange = () => syncFullscreenVisibility(doc);
            doc.addEventListener('fullscreenchange', onFsChange, true);
            doc.addEventListener('webkitfullscreenchange', onFsChange, true);
            const win = doc.defaultView;
            if (win && !win.__vmM4aFsResizeHooked) {
                win.__vmM4aFsResizeHooked = true;
                win.addEventListener('resize', onFsChange, true);
            }

            scanPlayers(doc);
        } catch (_) {}
    }

    let started = false;
    const startObserver = () => {
        if (started) return;
        started = true;
        observeDocument(document);
        setInterval(() => {
            observeDocument(document);
            safe(() => scanPlayers(document));
        }, 1000);
    };

    if (document.documentElement) {
        startObserver();
    } else {
        window.addEventListener('DOMContentLoaded', startObserver);
        const t = setInterval(() => {
            if (document.documentElement) {
                clearInterval(t);
                startObserver();
            }
        }, 50);
    }
})();
