import { askAirAssistant } from '../core/airApi.js';
import { escapeHtml } from '../core/sanitize.js';

/**
 * Formats safe inline bold markdown strictly after HTML escaping.
 * @param {string} text
 * @returns {string}
 */
function formatSimpleMarkdown(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br />');
}

/**
 * Wires the interactive AeroPulse Gen-AI Q&A panel and prompt chips.
 * @param {object} options
 * @param {HTMLElement | null} options.historyEl
 * @param {HTMLFormElement | null} options.formEl
 * @param {HTMLInputElement | null} options.inputEl
 * @param {HTMLButtonElement | null} options.submitBtn
 * @param {HTMLElement | null} options.enginePillEl
 * @param {NodeListOf<HTMLButtonElement>} options.promptButtons
 * @param {() => { telemetry: object | null, profileId: string }} options.getContext
 */
export function setupAiPanel({
  historyEl,
  formEl,
  inputEl,
  submitBtn,
  enginePillEl,
  promptButtons,
  getContext
}) {
  function appendMessage(role, text, meta = '') {
    if (!historyEl) {
      return;
    }
    const div = document.createElement('div');
    div.className = `ai-msg ${role}`;
    div.innerHTML = role === 'bot' ? formatSimpleMarkdown(text) : escapeHtml(text);
    if (meta) {
      const tag = document.createElement('div');
      tag.className = 'muted';
      tag.style.marginTop = '6px';
      tag.textContent = meta;
      div.appendChild(tag);
    }
    historyEl.appendChild(div);
    historyEl.scrollTop = historyEl.scrollHeight;
  }

  async function submitQuestion(rawQuestion) {
    const q = String(rawQuestion || '').trim();
    const { telemetry, profileId } = getContext();
    if (!q || !telemetry) {
      return;
    }

    appendMessage('user', q);
    if (submitBtn) {
      submitBtn.disabled = true;
    }

    try {
      const res = await askAirAssistant({
        question: q,
        city: telemetry.city,
        current: telemetry.current,
        hourly: telemetry.hourly,
        profileId
      });
      const engineText = res.engine === 'gemini' ? `✨ Gemini (${res.model})` : '⚡ Grounded Local Advisory';
      if (enginePillEl) {
        enginePillEl.textContent = engineText;
      }
      appendMessage('bot', res.answer, engineText);
    } catch (err) {
      appendMessage('bot', err?.message || 'Unable to reach assistant right now.');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
      }
    }
  }

  promptButtons.forEach(chip => {
    chip.addEventListener('click', () => submitQuestion(chip.textContent));
  });

  formEl?.addEventListener('submit', e => {
    e.preventDefault();
    if (!inputEl) {
      return;
    }
    const q = inputEl.value;
    inputEl.value = '';
    submitQuestion(q);
  });

  appendMessage(
    'bot',
    'Hi! Ask me anything about outdoor exercise, N95 masks, school commutes, or when to open windows based on live air quality.'
  );
}
