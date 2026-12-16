function redact(text) {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email]')
    .replace(/(?<!\d)(?:\+84[ .-]?|0)[35789](?:[ .-]?\d){8}(?!\d)/g, '[điện thoại]')
    .replace(/\b(?:cccd|cmnd|căn cước)\s*[:#-]?\s*\d{9,12}\b/gi, '[giấy tờ]')
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]+/gi, '$1');
}

// Only redact text. Do not rewrite binary image data or model parameters.
function redactMessages(messages) {
  return messages.map(message => {
    const { content, name, ...rest } = message;
    if (typeof content === 'string') return { ...rest, content: redact(content) };
    if (!Array.isArray(content)) return { ...rest, content };
    return { ...rest, content: content.map(part => typeof part?.text === 'string'
      ? { ...part, text: redact(part.text) } : part) };
  });
}
module.exports = { redactMessages };
