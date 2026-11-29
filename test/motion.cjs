// 共享取证统计：把 window.__h.frames 的逐帧样本压成几个数。test-model.cjs 与 test-dock.cjs 共用。
//
//   popLeft / popTop / popWidth  浮层相对基线的最大位移（逐帧取最大，一帧的跳动也逃不掉）
//   gapError                     浮层底边与锚点顶边的间距相对基线的最大误差（应恒为 8px）
//   edgeOffset / centerOffset    浮层左沿到锚点右沿 / 浮层中点到锚点中点的距离相对基线的最大误差
//                                （锚点平移时浮层要跟得上、锚点变宽变窄时浮层不许动 → 两者都应是 0）
//   dimFrames / rowMin           行透明度低于 1 的帧数与最低值
//   nativeDisabled               浮层里原生 disabled 控件数的峰值
//   trig*                        锚点几何在采样期间的范围
//   focus                        焦点去向（去重）
'use strict';

function motion(report) {
  const base = report.first;
  const frames = report.frames;
  const round = (value) => Math.round(value * 100) / 100;
  const gap = (frame) => (frame.pop && frame.trig ? frame.trig.top - frame.pop.bottom : null);
  const edge = (frame) => (frame.pop && frame.trig ? frame.pop.left - frame.trig.right : null);
  const center = (frame) => (frame.pop && frame.trig ? frame.pop.left + frame.pop.width / 2 - (frame.trig.left + frame.trig.width / 2) : null);
  const worst = (pick) => {
    let out = 0;
    for (const frame of frames) {
      const value = pick(frame);
      if (value !== null && value !== undefined) out = Math.max(out, Math.abs(value));
    }
    return round(out);
  };
  const span = (pick) => {
    const values = frames.map(pick).filter((value) => value !== null && value !== undefined);
    return values.length === 0 ? null : { min: round(Math.min(...values)), max: round(Math.max(...values)) };
  };
  const rowMin = span((frame) => frame.rowMin);
  const last = frames[frames.length - 1] || {};
  return {
    frames: frames.length,
    base: { pop: base.pop, trig: base.trig },
    popLeft: worst((frame) => (frame.pop ? frame.pop.left - base.pop.left : null)),
    popTop: worst((frame) => (frame.pop ? frame.pop.top - base.pop.top : null)),
    popWidth: worst((frame) => (frame.pop ? frame.pop.width - base.pop.width : null)),
    // 浮层底边离触发器应始终是 8px：任何一帧偏离都是画出来的「脱开 / 盖住」。
    gapError: worst((frame) => (gap(frame) === null ? null : gap(frame) - gap(base))),
    edgeOffset: worst((frame) => (edge(frame) === null ? null : edge(frame) - edge(base))),
    centerOffset: worst((frame) => (center(frame) === null ? null : center(frame) - center(base))),
    popHeight: span((frame) => (frame.pop ? frame.pop.height : null)),
    trigLeft: span((frame) => (frame.trig ? frame.trig.left : null)),
    trigRight: span((frame) => (frame.trig ? frame.trig.right : null)),
    trigTop: span((frame) => (frame.trig ? frame.trig.top : null)),
    trigWidth: span((frame) => (frame.trig ? frame.trig.width : null)),
    trigHeight: span((frame) => (frame.trig ? frame.trig.height : null)),
    glyphWidth: span((frame) => (frame.glyph ? frame.glyph.width : null)),
    // 采样结束时的净位移（锚点平移了多少、浮层跟了多少）。
    end: {
      popLeft: last.pop && base.pop ? round(last.pop.left - base.pop.left) : null,
      popTop: last.pop && base.pop ? round(last.pop.top - base.pop.top) : null,
      trigLeft: last.trig && base.trig ? round(last.trig.left - base.trig.left) : null,
      trigTop: last.trig && base.trig ? round(last.trig.top - base.trig.top) : null,
      trigRight: last.trig && base.trig ? round(last.trig.right - base.trig.right) : null,
    },
    dimFrames: frames.filter((frame) => frame.rowMin !== null && frame.rowMin < 0.999).length,
    rowMin: rowMin ? rowMin.min : null,
    nativeDisabled: Math.max(...frames.map((frame) => frame.nativeDisabled)),
    focus: [...new Set(frames.map((frame) => frame.focus))],
  };
}

module.exports = { motion };
