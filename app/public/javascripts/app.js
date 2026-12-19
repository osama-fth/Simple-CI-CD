'use strict';

document.addEventListener('DOMContentLoaded', () => {
  // Conferme su form distruttivi / mutativi (CSP-compliant)
  document.querySelectorAll('form[data-confirm]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      const message = form.getAttribute('data-confirm');
      if (message && !window.confirm(message)) {
        event.preventDefault();
      }
    });
  });

  // Modal: Aggiungi Copia Fisica
  document.querySelectorAll('.js-add-copy').forEach((button) => {
    button.addEventListener('click', () => {
      const isbn = button.dataset.isbn || '';
      const title = button.dataset.title || '';
      const form = document.getElementById('addCopyForm');
      const titleEl = document.getElementById('addCopyBookTitle');
      const inputEl = document.getElementById('copy_inventory');

      if (form) {
        form.action = '/libri/' + encodeURIComponent(isbn) + '/copie';
      }
      if (titleEl) {
        titleEl.textContent = 'Aggiunta copia per: ' + title;
      }
      if (inputEl) {
        inputEl.value = '';
      }
    });
  });

  // Modal: Modifica Libro
  document.querySelectorAll('.js-edit-book').forEach((button) => {
    button.addEventListener('click', () => {
      const form = document.getElementById('editBookForm');
      if (!form) {
        return;
      }
      const d = button.dataset;
      form.action = '/libri/' + encodeURIComponent(d.isbn || '') + '/modifica';
      document.getElementById('edit_isbn_display').value = d.isbn || '';
      document.getElementById('edit_titolo').value = d.titolo || '';
      document.getElementById('edit_anno').value = d.anno || '';
      document.getElementById('edit_pagine').value = d.pagine || '';
      document.getElementById('edit_genere').value = d.genere || '';
      document.getElementById('edit_eta').value = d.fascia || '';
      document.getElementById('edit_editore').value = d.editore || '';
      document.getElementById('edit_descrizione').value = d.descrizione || '';
    });
  });

  // Modal: Modifica Tesserato
  document.querySelectorAll('.js-edit-member').forEach((button) => {
    button.addEventListener('click', () => {
      const form = document.getElementById('editMemberForm');
      if (!form) {
        return;
      }
      const d = button.dataset;
      form.action = '/tesserati/' + encodeURIComponent(d.cf || '') + '/modifica';
      document.getElementById('editMemberNameDisplay').textContent = `${d.nomeCompleto || ''} (${d.cfMasked || ''})`;
      document.getElementById('edit_member_email').value = d.email || '';
      document.getElementById('edit_member_address').value = d.indirizzo || '';
    });
  });

  // Filtri live lato client per tabelle
  const filters = [
    { inputId: 'searchBookInput', rowSelector: '.book-row' },
    { inputId: 'searchLoanInput', rowSelector: '.loan-row' },
    { inputId: 'searchMemberInput', rowSelector: '.member-row' },
  ];

  filters.forEach(({ inputId, rowSelector }) => {
    const input = document.getElementById(inputId);
    if (!input) {
      return;
    }
    input.addEventListener('input', (event) => {
      const val = event.target.value.toLowerCase().trim();
      document.querySelectorAll(rowSelector).forEach((row) => {
        const text = row.textContent.toLowerCase();
        row.style.display = text.includes(val) ? '' : 'none';
      });
    });
  });
});
