import React from 'react'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'

export default function HelpChapterContents({ id, items }) {
  if (!items.length) return null

  return (
    <Directory
      className="erp-help-handbook-anchors"
      aria-label="本章目录"
      title={<strong>本章目录</strong>}
    >
      <ol id={id} className="erp-directory-list">
        {items.map((item) => (
          <li key={item.id}>
            <DirectoryItem
              href={`#${item.id}`}
            >
              <span>{item.title}</span>
            </DirectoryItem>
          </li>
        ))}
      </ol>
    </Directory>
  )
}
