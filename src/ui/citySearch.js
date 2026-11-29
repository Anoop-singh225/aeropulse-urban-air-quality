import { searchCities } from '../core/airApi.js';
import { escapeHtml } from '../core/sanitize.js';

/**
 * Attaches debounced geocoding search and keyboard-navigable ARIA combobox behavior.
 * @param {object} options
 * @param {HTMLInputElement | null} options.inputEl
 * @param {HTMLElement | null} options.dropdownEl
 * @param {(city: object) => void} options.onSelectCity
 */
export function setupCitySearch({ inputEl, dropdownEl, onSelectCity }) {
  if (!inputEl || !dropdownEl) {
    return;
  }

  let searchTimer = null;
  let searchAbort = null;
  let results = [];
  let highlightedIndex = -1;

  function closeDropdown() {
    dropdownEl.classList.add('hidden');
    inputEl.setAttribute('aria-expanded', 'false');
    highlightedIndex = -1;
  }

  function updateOptionHighlight() {
    const options = dropdownEl.querySelectorAll('.search-option');
    options.forEach((opt, idx) => {
      opt.setAttribute('aria-selected', idx === highlightedIndex ? 'true' : 'false');
    });
  }

  function chooseCity(idx) {
    const chosen = results[idx];
    if (!chosen) {
      return;
    }
    inputEl.value = chosen.name;
    closeDropdown();
    onSelectCity(chosen);
  }

  inputEl.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = inputEl.value.trim();
    if (q.length < 2) {
      closeDropdown();
      return;
    }

    searchTimer = setTimeout(async () => {
      try {
        if (searchAbort) {
          searchAbort.abort();
        }
        searchAbort = new AbortController();
        results = await searchCities(q, { signal: searchAbort.signal });
        if (!results.length) {
          closeDropdown();
          return;
        }
        highlightedIndex = -1;
        dropdownEl.innerHTML = results
          .map(
            (c, idx) =>
              `<button class="search-option" role="option" aria-selected="false" data-idx="${idx}" type="button"><span>${escapeHtml(c.name)}</span><span class="muted">${escapeHtml([c.admin1, c.country].filter(Boolean).join(', '))}</span></button>`
          )
          .join('');
        dropdownEl.classList.remove('hidden');
        inputEl.setAttribute('aria-expanded', 'true');

        dropdownEl.querySelectorAll('.search-option').forEach(opt => {
          opt.addEventListener('click', () => chooseCity(Number(opt.dataset.idx)));
        });
      } catch (err) {
        if (err?.name !== 'AbortError') {
          console.warn('City search failed:', err?.message || 'unknown');
        }
        closeDropdown();
      }
    }, 240);
  });

  inputEl.addEventListener('keydown', e => {
    if (dropdownEl.classList.contains('hidden') || results.length === 0) {
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      highlightedIndex = (highlightedIndex + 1) % results.length;
      updateOptionHighlight();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      highlightedIndex = highlightedIndex <= 0 ? results.length - 1 : highlightedIndex - 1;
      updateOptionHighlight();
    } else if (e.key === 'Enter' && highlightedIndex >= 0) {
      e.preventDefault();
      chooseCity(highlightedIndex);
    } else if (e.key === 'Escape') {
      closeDropdown();
    }
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('.search-cluster')) {
      closeDropdown();
    }
  });
}
