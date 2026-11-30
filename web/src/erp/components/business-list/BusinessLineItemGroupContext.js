import { createContext, useContext } from 'react'
import { Form } from 'antd'

export const BusinessLineItemGroupContext = createContext(null)

export function useBusinessLineItemGroup() {
  const group = useContext(BusinessLineItemGroupContext)
  const form = Form.useFormInstance()
  return group?.form === form ? group : null
}
