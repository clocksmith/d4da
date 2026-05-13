// Pure DOM primitive. No side effects, no semantic knowledge.
export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const table = doc.createElement('table');
    table.style.width = '100%';
    table.style.borderCollapse = 'collapse';
    table.style.fontSize = '14px';

    const thead = doc.createElement('thead');
    const tbody = doc.createElement('tbody');
    table.appendChild(thead);
    table.appendChild(tbody);

    function render(columns, rows) {
      thead.innerHTML = '';
      tbody.innerHTML = '';

      const cols = columns ?? [];
      const data = rows ?? [];

      if (cols.length > 0) {
        const tr = doc.createElement('tr');
        for (let c = 0; c < cols.length; c++) {
          const th = doc.createElement('th');
          const col = cols[c];
          th.textContent = typeof col === 'string' ? col : (col.label ?? col.key ?? '');
          th.style.textAlign = 'left';
          th.style.padding = '8px 12px';
          th.style.borderBottom = '2px solid #e0e0e0';
          th.style.fontWeight = '600';
          tr.appendChild(th);
        }
        thead.appendChild(tr);
      }

      for (let r = 0; r < data.length; r++) {
        const tr = doc.createElement('tr');
        const row = data[r];
        for (let c = 0; c < cols.length; c++) {
          const td = doc.createElement('td');
          const col = cols[c];
          const key = typeof col === 'string' ? col : (col.key ?? col);
          td.textContent = row[key] != null ? String(row[key]) : '';
          td.style.padding = '8px 12px';
          td.style.borderBottom = '1px solid #eee';
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
    }

    render(params.columns, params.rows);
    root.appendChild(table);

    return {
      update(params) {
        render(params.columns, params.rows);
      },
      destroy() {
        table.remove();
      }
    };
  }
};
