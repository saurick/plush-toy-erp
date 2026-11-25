import React, { createContext, useContext } from 'react'

export const SearchMatchContext = createContext('')

function matchPattern(keyword) {
  const literal = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(${literal})`, 'iu')
}

export function matchesSearchText(text, keyword) {
  return Boolean(keyword && typeof text === 'string' && matchPattern(keyword).test(text))
}

export default function SearchMatch({ children }) {
  const keyword = useContext(SearchMatchContext)
  if (!keyword || typeof children !== 'string') return children
  const parts = children.split(matchPattern(keyword))
  if (parts.length === 1) return children
  return parts.map((part, index) => index % 2
    ? <mark className="erp-search-match" key={index}>{part}</mark>
    : part)
}
