export function flattenSelectionOptions(categories = []) {
  return (Array.isArray(categories) ? categories : []).flatMap((category, categoryIndex) => {
    const categoryId = String(category.id || category.value || "category-" + categoryIndex);
    const categoryValue = String(category.value || "category:" + categoryId);
    const children = Array.isArray(category.items) ? category.items : Array.isArray(category.forms) ? category.forms : [];
    return [
      {
        kind: "category",
        value: categoryValue,
        label: String(category.label || categoryId),
        categoryId,
        depth: 0,
        disabled: Boolean(category.disabled)
      },
      ...children.map((item, itemIndex) => ({
        kind: "form",
        value: String(item.value || item.id || categoryId + ":form-" + itemIndex),
        label: String(item.label || item.name || item.value || "Untitled form"),
        categoryId,
        depth: 1,
        disabled: Boolean(category.disabled || item.disabled)
      }))
    ];
  });
}

export function getNextEnabledIndex(options, currentIndex, direction = 1) {
  const rows = Array.isArray(options) ? options : [];
  if (!rows.length) return -1;
  const step = direction < 0 ? -1 : 1;
  for (let offset = 1; offset <= rows.length; offset += 1) {
    const candidate = currentIndex < 0
      ? (step > 0 ? offset - 1 : rows.length - offset)
      : (currentIndex + step * offset + rows.length * 2) % rows.length;
    if (!rows[candidate]?.disabled) return candidate;
  }
  return -1;
}

export function getSelectedOption(options, value) {
  return (Array.isArray(options) ? options : []).find(option => option.value === value) || null;
}
