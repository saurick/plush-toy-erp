import React from 'react'
import { Tag } from 'antd'
import BusinessCard from '@/common/components/layout/BusinessCard.jsx'
import '../../components/workflow/workflowTaskIdentity.css'

const ROWS = [0, 1, 2, 3]

function SkeletonBlock({ className = '' }) {
  return <span className={`mobile-role-skeleton__block ${className}`} />
}

export default function MobileTaskListSkeleton() {
  return (
    <div
      className="mobile-role-skeleton mobile-task-card-list"
      data-testid="mobile-role-task-skeleton"
      data-skeleton-row-count={ROWS.length}
      aria-hidden="true"
    >
      {ROWS.map((row) => (
        <BusinessCard key={row} mobile compact className="mobile-task-list-row mobile-role-skeleton__row">
          <div className="erp-task-identity erp-task-identity--compact erp-task-identity--card">
            <BusinessCard.Body className="erp-task-identity__card-body">
              <SkeletonBlock className="mobile-role-skeleton__image" />
              <div className="erp-task-identity__content">
                <BusinessCard.Heading className="erp-task-identity__card-heading">
                  <span className="erp-task-identity__heading">
                    <SkeletonBlock className="mobile-role-skeleton__title" />
                    <SkeletonBlock className="mobile-role-skeleton__suffix" />
                  </span>
                  <Tag className="mobile-task-list-status mobile-role-skeleton__block mobile-role-skeleton__status">{'\u00a0'}</Tag>
                </BusinessCard.Heading>
                <span className="erp-task-identity__item">
                  <SkeletonBlock className="mobile-role-skeleton__product" />
                  <SkeletonBlock className="mobile-role-skeleton__meta" />
                  <SkeletonBlock className="erp-task-identity__source mobile-role-skeleton__source" />
                </span>
              </div>
            </BusinessCard.Body>
          </div>
          <BusinessCard.Footer className="mobile-task-list-row__footer">
            <SkeletonBlock className="mobile-role-skeleton__assignee" />
            <SkeletonBlock className="mobile-role-skeleton__time" />
          </BusinessCard.Footer>
        </BusinessCard>
      ))}
    </div>
  )
}
