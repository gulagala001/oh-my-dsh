export { scaledValue as scaledSettingValue } from '../scaled-value.mjs';

export function savedBackground(current, value, submitted) {
  const changed = current.text !== submitted;
  return { ...current, text: changed ? current.text : value.text, saved: value.text, revision: value.revision,
    status: changed ? '提交内容已保存；新修改尚未保存' : '已保存', conflict: false, latest: null, busy: false };
}
