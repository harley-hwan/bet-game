// 음악 출력 (AudioWorklet). 메인 스레드의 MusicEngine이 512프레임씩 그려 보낸 PCM을 차례로 내보내는 FIFO일 뿐이다 (WebAudioOutput.kt).
// - 'data' {gen, buf, frames[, cut]}: buf는 Float32Array(frames*2), 왼쪽 다음 오른쪽 (planar). 다 내보낸 버퍼는 'free'로 돌려준다.
// - 'cut' {gen, fade} (또는 data의 cut): 쌓인 소리를 fade 프레임에 걸쳐 새 세대로 바꾼다 (MusicGate.flush). 옛 세대 data는 바로 돌려준다.
// - 'reset' {gen}: 쌓인 것을 모두 버린다. 'end': 이번 재생이 끝났다 (다 내보내고 조용해져도 굶은 게 아니다).
// 굶으면 'dry'를 한 번, 다시 차면 'wet' {frames}로 굶은 길이를 알린다.
class Fifo {
  constructor(port) { this.port = port; this.q = []; this.pos = 0; this.frames = 0; }
  push(c) { this.q.push(c); this.frames += c.frames; }
  give(c) { this.port.postMessage({ t: 'free', gen: c.gen, buf: c.buf, frame: currentFrame }, [c.buf.buffer]); }
  drop() { for (const c of this.q) this.give(c); this.q = []; this.pos = 0; this.frames = 0; }
  read(L, R, off, n, g0, dg, add) {
    let i = 0;
    while (i < n && this.q.length) {
      const c = this.q[0], b = c.buf, k = Math.min(n - i, c.frames - this.pos);
      for (let j = 0; j < k; j++) {
        const g = Math.min(1, Math.max(0, g0 + dg * (i + j)));
        const l = b[this.pos + j] * g, r = b[c.frames + this.pos + j] * g; // planar: L then R
        if (add) { L[off + i + j] += l; R[off + i + j] += r; } else { L[off + i + j] = l; R[off + i + j] = r; }
      }
      i += k; this.pos += k; this.frames -= k;
      if (this.pos === c.frames) { this.q.shift(); this.pos = 0; this.give(c); }
    }
    return i;
  }
}

class BetGamePcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cur = new Fifo(this.port); this.old = new Fifo(this.port);
    this.gen = 0; this.xf = 0; this.xfLen = 1; this.started = false; this.ending = false; this.dry = false; this.dryFrames = 0;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.t === 'data') {
        // 끊기와 첫 버퍼를 한 메시지로 받는다: 둘 사이에 렌더 주기가 끼면 새 소리가 페이드 없이 툭 들어온다.
        if (m.cut > 0) this.cut(m.gen, m.cut);
        if (m.gen !== this.gen) { this.cur.give(m); return; }
        this.cur.push(m); this.started = true; this.ending = false;
      }
      else if (m.t === 'cut') this.cut(m.gen, m.fade);
      else if (m.t === 'reset') { this.wet(); this.cur.drop(); this.old.drop(); this.gen = m.gen; this.xf = 0; this.started = false; this.ending = false; }
      else if (m.t === 'end') { this.ending = true; }
    };
  }
  // 지금 쌓인 것(cur)을 old로 넘겨 페이드아웃하고, 새 세대는 비어 있는 cur로 페이드인한다.
  // 쌓인 것도 페이드 중인 것도 없으면(조용하다가 시작) 페이드인 없이 바로: 스팅어의 첫 타격이 깎이지 않게.
  cut(gen, fade) {
    if (this.cur.frames === 0 && this.xf === 0) { this.cur.drop(); this.gen = gen; return; }
    this.old.drop(); const t = this.old; this.old = this.cur; this.cur = t;
    this.gen = gen; this.xfLen = this.xf = Math.max(1, fade | 0);
  }
  wet() {
    if (!this.dry) return;
    this.dry = false; this.port.postMessage({ t: 'wet', frames: this.dryFrames }); this.dryFrames = 0;
  }
  process(_in, outputs) {
    const L = outputs[0][0], R = outputs[0][1], n = L.length;
    const fading = this.xf > 0, d = 1 / this.xfLen, x0 = (this.xfLen - this.xf) * d;
    const got = this.cur.read(L, R, 0, n, fading ? x0 : 1, fading ? d : 0, false);
    if (got < n) { L.fill(0, got); R.fill(0, got); }
    if (fading) { const k = Math.min(n, this.xf); this.old.read(L, R, 0, k, 1 - x0, -d, true); this.xf -= k; if (!this.xf) this.old.drop(); }
    if (got < n && this.started && !fading) {
      if (this.ending) { this.started = false; this.ending = false; this.wet(); }
      else {
        if (!this.dry) { this.dry = true; this.port.postMessage({ t: 'dry', frame: currentFrame, missing: n - got }); }
        this.dryFrames += n - got;
      }
    } else if (got === n) this.wet();
    return true;
  }
}

registerProcessor('betgame-pcm', BetGamePcm);
