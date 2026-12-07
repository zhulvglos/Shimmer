// Figma「闪念-便签页-图标方案」导出的 41 个图标里的 28 个（P0 外壳用到的）。
// 路径数据直接取自 SVG 文件；描边用 currentColor（由 CSS 控制颜色），
// filled=true 的路径用 currentColor 填充（实心图标，如 + 号、调色板色块）。
// widths 是每条描边路径在 Figma 里的线宽（stroked 路径才有意义）。
export interface FigIconData {
  viewBox: string;
  paths: string[];
  filled: boolean[];
  widths: number[];
}

export const FIG_ICONS: Record<string, FigIconData> = {
  "window-search": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2"], filled: [false, false], widths: [1.3875, 1.3875] },
  "window-pin": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2"], filled: [false, false], widths: [1.3875, 1.3875] },
  "window-settings": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2"], filled: [false, false], widths: [1.3875, 1.3875] },
  "secondary-add": { viewBox: "0 0 18 18", paths: ["icon"], filled: [true], widths: [0] },
  "secondary-todo": { viewBox: "0 0 18 18", paths: ["Vector"], filled: [false], widths: [1.3875] },
  "secondary-done": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2"], filled: [false, false], widths: [1.3875, 1.3875] },
  "secondary-recycle": { viewBox: "0 0 17 17", paths: ["Vector", "Vector_2", "Vector_3", "Vector_4", "Vector_5"], filled: [false, false, false, false, false], widths: [1.31042, 1.31042, 1.31042, 1.31042, 1.31042] },
  "secondary-star-outline": { viewBox: "0 0 18 18", paths: ["Vector"], filled: [false], widths: [1.3875] },
  "secondary-recording-mic": { viewBox: "0 0 19 19", paths: ["Vector", "Vector_2", "Vector_3"], filled: [false, false, false], widths: [1.46458, 1.46458, 1.46458] },
  "secondary-transcribed": { viewBox: "0 0 19 19", paths: ["Vector", "Vector_2", "Vector_3"], filled: [false, false, false], widths: [1.46458, 1.46458, 1.46458] },
  "secondary-untranscribed": { viewBox: "0 0 19 19", paths: ["Vector", "Vector_2", "Vector_3", "Vector_4"], filled: [false, false, false, false], widths: [1.46458, 1.46458, 1.46458, 1.46458] },
  "secondary-ai-news": { viewBox: "0 0 19 19", paths: ["Vector", "Vector_2", "Vector_3", "Vector_4"], filled: [false, false, false, false], widths: [1.46458, 1.46458, 1.46458, 1.46458] },
  "secondary-hot": { viewBox: "0 0 19 19", paths: ["Vector"], filled: [false], widths: [1.46458] },
  "secondary-model": { viewBox: "0 0 19 19", paths: ["Vector", "Vector_2", "Vector_3", "Vector_4", "Vector_5", "Vector_6", "Vector_7", "Vector_8", "Vector_9", "Vector_10", "Vector_11", "Vector_12", "Vector_13", "Vector_14"], filled: [false, false, false, false, false, false, false, false, false, false, false, false, false, false], widths: [1.46458, 1.46458, 1.46458, 1.46458, 1.46458, 1.46458, 1.46458, 1.46458, 1.46458, 1.46458, 1.46458, 1.46458, 1.46458, 1.46458] },
  "avatar-person": { viewBox: "0 0 16 16", paths: ["Vector", "Vector_2"], filled: [false, false], widths: [1.23333, 1.23333] },
  "bell-unset": { viewBox: "0 0 14 14", paths: ["Vector", "Vector_2"], filled: [false, false], widths: [1.07917, 1.07917] },
  "export": { viewBox: "0 0 16 16", paths: ["Vector", "Vector_2", "Vector_3"], filled: [false, false, false], widths: [1.23333, 1.23333, 1.23333] },
  "settings-theme": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2", "Vector_3", "Vector_4", "Vector_5"], filled: [false, true, true, true, true], widths: [1.3875, 1.3875, 1.3875, 1.3875, 1.3875] },
  "settings-review": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2", "Vector_3", "Vector_4", "Vector_5", "Vector_6"], filled: [false, false, false, false, false, false], widths: [1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875] },
  "settings-fontsize": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2", "Vector_3", "Vector_4"], filled: [false, false, false, false], widths: [1.3875, 1.3875, 1.3875, 1.3875] },
  "settings-shortcuts": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2", "Vector_3", "Vector_4", "Vector_5", "Vector_6", "Vector_7", "Vector_8", "Vector_9"], filled: [false, false, false, false, false, false, false, false, false], widths: [1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875] },
  "settings-export": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2", "Vector_3"], filled: [false, false, false], widths: [1.3875, 1.3875, 1.3875] },
  "settings-import": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2", "Vector_3"], filled: [false, false, false], widths: [1.3875, 1.3875, 1.3875] },
  "settings-recording-folder": { viewBox: "0 0 18 18", paths: ["Vector"], filled: [false], widths: [1.3875] },
  "settings-transcription": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2", "Vector_3", "Vector_4", "Vector_5", "Vector_6", "Vector_7", "Vector_8", "Vector_9", "Vector_10", "Vector_11", "Vector_12", "Vector_13", "Vector_14"], filled: [false, false, false, false, false, false, false, false, false, false, false, false, false, false], widths: [1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875] },
  "settings-summary": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2", "Vector_3", "Vector_4", "Vector_5", "Vector_6"], filled: [false, false, false, false, false, false], widths: [1.3875, 1.3875, 1.3875, 1.3875, 1.3875, 1.3875] },
  "settings-mic": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2", "Vector_3"], filled: [false, false, false], widths: [1.3875, 1.3875, 1.3875] },
  "settings-speaker": { viewBox: "0 0 18 18", paths: ["Vector", "Vector_2", "Vector_3"], filled: [false, false, false], widths: [1.3875, 1.3875, 1.3875] },
};
