export function shouldUseDirectFilterChoices({ options = [], mode, showSearch, onSearch, labelInValue }) {
  if (mode || showSearch || onSearch || labelInValue) return false
  return options.length > 0 && options.every((option) => !option.options && typeof option.label === 'string')
}

// A bookmarked text query remains clearable until the user selects an exact value.
export const savedTextFilterValue = -1

export function withSavedTextFilter(options, text) {
  return text ? [{ value: savedTextFilterValue, label: `名称包含「${text}」`, disabled: true }, ...options] : options
}
