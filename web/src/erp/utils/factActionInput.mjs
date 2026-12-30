export function factActionInput(defaultMessage) {
  function invalidContract(message = defaultMessage) {
    const error = new Error(message)
    error.isInvalidResponse = true
    return error
  }

  function requiredText(value, maxLength = 128) {
    if (typeof value !== 'string') throw invalidContract()
    const text = value.trim()
    if (!text || [...text].length > maxLength) throw invalidContract()
    return text
  }

  function optionalText(value, maxLength = 255) {
    if (value === undefined || value === null || value === '') return undefined
    return requiredText(value, maxLength)
  }

  return { invalidContract, requiredText, optionalText }
}
