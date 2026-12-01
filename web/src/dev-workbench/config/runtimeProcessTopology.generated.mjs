// 由 node scripts/qa/dev-flow-state-canonical-contract.mjs --write 生成，请勿手改。
export const RuntimeProcessTopology = [
  {
    key: 'sales_order_acceptance/approval_pmc',
    processKey: 'sales_order_acceptance',
    processVersion: 'v1',
    variantKey: 'approval_pmc',
    businessRefType: 'sales_order',
    nodes: [
      {
        key: 'submit_sales_order',
        type: 'domain_command',
        ownerPool: null,
        action: 'SalesOrderUsecase.SubmitSalesOrder',
        permission: [
          'sales_order.submit'
        ],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'business_source'
          },
          outputs: [
            {
              evidence: 'sales_order_submitted',
              to: 'order_approval'
            }
          ]
        }
      },
      {
        key: 'order_approval',
        type: 'approval',
        ownerPool: 'boss',
        action: null,
        permission: [
          'workflow.task.approve'
        ],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_submitted'
          },
          outputs: [
            {
              evidence: 'sales_order_activation_authorized',
              to: 'activate_sales_order',
              branchPolicy: 'sales_order.approval_outcome'
            },
            {
              evidence: 'sales_order_approval_rejected',
              to: 'reject_sales_order',
              branchPolicy: 'sales_order.approval_outcome'
            }
          ]
        }
      },
      {
        key: 'activate_sales_order',
        type: 'domain_command',
        ownerPool: null,
        action: 'SalesOrderUsecase.ActivateSalesOrderForProcessCommand',
        permission: [
          'workflow.task.approve'
        ],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_activation_authorized'
          },
          outputs: [
            {
              evidence: 'sales_order_activated',
              to: 'order_review'
            }
          ]
        }
      },
      {
        key: 'order_review',
        type: 'human_task',
        ownerPool: 'order_review',
        action: null,
        permission: [
          'workflow.task.complete'
        ],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_activated'
          },
          outputs: [
            {
              evidence: 'sales_order_pmc_review_done',
              to: 'end'
            }
          ]
        }
      },
      {
        key: 'end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_pmc_review_done'
          },
          outputs: []
        }
      },
      {
        key: 'reject_sales_order',
        type: 'domain_command',
        ownerPool: null,
        action: 'SalesOrderUsecase.RejectSalesOrderForProcessCommand',
        permission: [
          'workflow.task.reject'
        ],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_approval_rejected'
          },
          outputs: [
            {
              evidence: 'sales_order_rejection_applied',
              to: 'sales_order_rejected_end'
            }
          ]
        }
      },
      {
        key: 'sales_order_rejected_end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_rejection_applied'
          },
          outputs: []
        }
      }
    ],
    edges: [
      {
        from: 'submit_sales_order',
        to: 'order_approval',
        evidence: 'sales_order_submitted'
      },
      {
        from: 'order_approval',
        to: 'activate_sales_order',
        evidence: 'sales_order_activation_authorized',
        branchPolicy: 'sales_order.approval_outcome'
      },
      {
        from: 'order_approval',
        to: 'reject_sales_order',
        evidence: 'sales_order_approval_rejected',
        branchPolicy: 'sales_order.approval_outcome'
      },
      {
        from: 'activate_sales_order',
        to: 'order_review',
        evidence: 'sales_order_activated'
      },
      {
        from: 'order_review',
        to: 'end',
        evidence: 'sales_order_pmc_review_done'
      },
      {
        from: 'reject_sales_order',
        to: 'sales_order_rejected_end',
        evidence: 'sales_order_rejection_applied'
      }
    ]
  },
  {
    key: 'sales_order_acceptance/approval_engineering_pmc',
    processKey: 'sales_order_acceptance',
    processVersion: 'v1',
    variantKey: 'approval_engineering_pmc',
    businessRefType: 'sales_order',
    nodes: [
      {
        key: 'submit_sales_order',
        type: 'domain_command',
        ownerPool: null,
        action: 'SalesOrderUsecase.SubmitSalesOrder',
        permission: [
          'sales_order.submit'
        ],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'business_source'
          },
          outputs: [
            {
              evidence: 'sales_order_submitted',
              to: 'order_approval'
            }
          ]
        }
      },
      {
        key: 'order_approval',
        type: 'approval',
        ownerPool: 'boss',
        action: null,
        permission: [
          'workflow.task.approve'
        ],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_submitted'
          },
          outputs: [
            {
              evidence: 'sales_order_activation_authorized',
              to: 'activate_sales_order',
              branchPolicy: 'sales_order.approval_outcome'
            },
            {
              evidence: 'sales_order_approval_rejected',
              to: 'reject_sales_order',
              branchPolicy: 'sales_order.approval_outcome'
            }
          ]
        }
      },
      {
        key: 'activate_sales_order',
        type: 'domain_command',
        ownerPool: null,
        action: 'SalesOrderUsecase.ActivateSalesOrderForProcessCommand',
        permission: [
          'workflow.task.approve'
        ],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_activation_authorized'
          },
          outputs: [
            {
              evidence: 'sales_order_activated',
              to: 'engineering_data'
            }
          ]
        }
      },
      {
        key: 'engineering_data',
        type: 'human_task',
        ownerPool: 'engineering_data',
        action: null,
        permission: [
          'workflow.task.complete'
        ],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_activated'
          },
          outputs: [
            {
              evidence: 'sales_order_engineering_task_done',
              to: 'order_review'
            }
          ]
        }
      },
      {
        key: 'order_review',
        type: 'human_task',
        ownerPool: 'order_review',
        action: null,
        permission: [
          'workflow.task.complete'
        ],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_engineering_task_done'
          },
          outputs: [
            {
              evidence: 'sales_order_pmc_review_done',
              to: 'end'
            }
          ]
        }
      },
      {
        key: 'end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_pmc_review_done'
          },
          outputs: []
        }
      },
      {
        key: 'reject_sales_order',
        type: 'domain_command',
        ownerPool: null,
        action: 'SalesOrderUsecase.RejectSalesOrderForProcessCommand',
        permission: [
          'workflow.task.reject'
        ],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_approval_rejected'
          },
          outputs: [
            {
              evidence: 'sales_order_rejection_applied',
              to: 'sales_order_rejected_end'
            }
          ]
        }
      },
      {
        key: 'sales_order_rejected_end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'sales_order',
          input: {
            kind: 'handoff',
            evidence: 'sales_order_rejection_applied'
          },
          outputs: []
        }
      }
    ],
    edges: [
      {
        from: 'submit_sales_order',
        to: 'order_approval',
        evidence: 'sales_order_submitted'
      },
      {
        from: 'order_approval',
        to: 'activate_sales_order',
        evidence: 'sales_order_activation_authorized',
        branchPolicy: 'sales_order.approval_outcome'
      },
      {
        from: 'order_approval',
        to: 'reject_sales_order',
        evidence: 'sales_order_approval_rejected',
        branchPolicy: 'sales_order.approval_outcome'
      },
      {
        from: 'activate_sales_order',
        to: 'engineering_data',
        evidence: 'sales_order_activated'
      },
      {
        from: 'engineering_data',
        to: 'order_review',
        evidence: 'sales_order_engineering_task_done'
      },
      {
        from: 'order_review',
        to: 'end',
        evidence: 'sales_order_pmc_review_done'
      },
      {
        from: 'reject_sales_order',
        to: 'sales_order_rejected_end',
        evidence: 'sales_order_rejection_applied'
      }
    ]
  },
  {
    key: 'material_supply/purchase_order_approval',
    processKey: 'material_supply',
    processVersion: 'v1',
    variantKey: 'purchase_order_approval',
    businessRefType: 'purchase_order',
    nodes: [
      {
        key: 'submit_purchase_order',
        type: 'domain_command',
        ownerPool: null,
        action: 'PurchaseOrderUsecase.SubmitPurchaseOrderForProcessCommand',
        permission: [
          'purchase.order.submit'
        ],
        ports: {
          businessRefType: 'purchase_order',
          input: {
            kind: 'business_source'
          },
          outputs: [
            {
              evidence: 'purchase_order_submitted',
              to: 'purchase_order_approval'
            }
          ]
        }
      },
      {
        key: 'purchase_order_approval',
        type: 'approval',
        ownerPool: 'boss',
        action: null,
        permission: [
          'workflow.task.approve'
        ],
        ports: {
          businessRefType: 'purchase_order',
          input: {
            kind: 'handoff',
            evidence: 'purchase_order_submitted'
          },
          outputs: [
            {
              evidence: 'purchase_order_approval_authorized',
              to: 'approve_purchase_order',
              branchPolicy: 'purchase_order.approval_outcome'
            },
            {
              evidence: 'purchase_order_approval_rejected',
              to: 'reject_purchase_order',
              branchPolicy: 'purchase_order.approval_outcome'
            }
          ]
        }
      },
      {
        key: 'approve_purchase_order',
        type: 'domain_command',
        ownerPool: null,
        action: 'PurchaseOrderUsecase.ApprovePurchaseOrder',
        permission: [
          'workflow.task.approve'
        ],
        ports: {
          businessRefType: 'purchase_order',
          input: {
            kind: 'handoff',
            evidence: 'purchase_order_approval_authorized'
          },
          outputs: [
            {
              evidence: 'purchase_order_approved',
              to: 'end'
            }
          ]
        }
      },
      {
        key: 'end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'purchase_order',
          input: {
            kind: 'handoff',
            evidence: 'purchase_order_approved'
          },
          outputs: []
        }
      },
      {
        key: 'reject_purchase_order',
        type: 'domain_command',
        ownerPool: null,
        action: 'PurchaseOrderUsecase.RejectPurchaseOrderForProcessCommand',
        permission: [
          'workflow.task.reject'
        ],
        ports: {
          businessRefType: 'purchase_order',
          input: {
            kind: 'handoff',
            evidence: 'purchase_order_approval_rejected'
          },
          outputs: [
            {
              evidence: 'purchase_order_rejection_applied',
              to: 'purchase_order_rejected_end'
            }
          ]
        }
      },
      {
        key: 'purchase_order_rejected_end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'purchase_order',
          input: {
            kind: 'handoff',
            evidence: 'purchase_order_rejection_applied'
          },
          outputs: []
        }
      }
    ],
    edges: [
      {
        from: 'submit_purchase_order',
        to: 'purchase_order_approval',
        evidence: 'purchase_order_submitted'
      },
      {
        from: 'purchase_order_approval',
        to: 'approve_purchase_order',
        evidence: 'purchase_order_approval_authorized',
        branchPolicy: 'purchase_order.approval_outcome'
      },
      {
        from: 'purchase_order_approval',
        to: 'reject_purchase_order',
        evidence: 'purchase_order_approval_rejected',
        branchPolicy: 'purchase_order.approval_outcome'
      },
      {
        from: 'approve_purchase_order',
        to: 'end',
        evidence: 'purchase_order_approved'
      },
      {
        from: 'reject_purchase_order',
        to: 'purchase_order_rejected_end',
        evidence: 'purchase_order_rejection_applied'
      }
    ]
  },
  {
    key: 'finished_goods_delivery/shipment_finance_approval',
    processKey: 'finished_goods_delivery',
    processVersion: 'v1',
    variantKey: 'shipment_finance_approval',
    businessRefType: 'shipment',
    nodes: [
      {
        key: 'shipment_finance_approval',
        type: 'approval',
        ownerPool: 'finance',
        action: null,
        permission: [
          'workflow.task.approve'
        ],
        ports: {
          businessRefType: 'shipment',
          input: {
            kind: 'business_source'
          },
          outputs: [
            {
              evidence: 'shipment_finance_approval_authorized',
              to: 'shipment_finance_release',
              branchPolicy: 'shipment.finance_approval_outcome'
            },
            {
              evidence: 'shipment_finance_approval_rejected',
              to: 'shipment_finance_reject',
              branchPolicy: 'shipment.finance_approval_outcome'
            }
          ]
        }
      },
      {
        key: 'shipment_finance_release',
        type: 'domain_command',
        ownerPool: 'shipment_finance_release',
        action: 'OperationalFactUsecase.RecordShipmentFinanceRelease',
        permission: [
          'finance.receivable.confirm'
        ],
        ports: {
          businessRefType: 'shipment',
          input: {
            kind: 'handoff',
            evidence: 'shipment_finance_approval_authorized'
          },
          outputs: [
            {
              evidence: 'shipment_finance_release_recorded',
              to: 'end'
            }
          ]
        }
      },
      {
        key: 'end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'shipment',
          input: {
            kind: 'handoff',
            evidence: 'shipment_finance_release_recorded'
          },
          outputs: []
        }
      },
      {
        key: 'shipment_finance_reject',
        type: 'domain_command',
        ownerPool: null,
        action: 'OperationalFactUsecase.RecordShipmentFinanceRejection',
        permission: [
          'workflow.task.reject'
        ],
        ports: {
          businessRefType: 'shipment',
          input: {
            kind: 'handoff',
            evidence: 'shipment_finance_approval_rejected'
          },
          outputs: [
            {
              evidence: 'shipment_finance_rejection_recorded',
              to: 'shipment_finance_rejected_end'
            }
          ]
        }
      },
      {
        key: 'shipment_finance_rejected_end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'shipment',
          input: {
            kind: 'handoff',
            evidence: 'shipment_finance_rejection_recorded'
          },
          outputs: []
        }
      }
    ],
    edges: [
      {
        from: 'shipment_finance_approval',
        to: 'shipment_finance_release',
        evidence: 'shipment_finance_approval_authorized',
        branchPolicy: 'shipment.finance_approval_outcome'
      },
      {
        from: 'shipment_finance_approval',
        to: 'shipment_finance_reject',
        evidence: 'shipment_finance_approval_rejected',
        branchPolicy: 'shipment.finance_approval_outcome'
      },
      {
        from: 'shipment_finance_release',
        to: 'end',
        evidence: 'shipment_finance_release_recorded'
      },
      {
        from: 'shipment_finance_reject',
        to: 'shipment_finance_rejected_end',
        evidence: 'shipment_finance_rejection_recorded'
      }
    ]
  },
  {
    key: 'finance_payment_approval/approval_post',
    processKey: 'finance_payment_approval',
    processVersion: 'v1',
    variantKey: 'approval_post',
    businessRefType: 'finance_payment',
    nodes: [
      {
        key: 'finance_payment_approval',
        type: 'approval',
        ownerPool: 'boss',
        action: null,
        permission: [
          'finance.payment.approve'
        ],
        ports: {
          businessRefType: 'finance_payment',
          input: {
            kind: 'business_source'
          },
          outputs: [
            {
              evidence: 'finance_payment_approval_authorized',
              to: 'approve_finance_payment',
              branchPolicy: 'finance_payment.approval_outcome'
            },
            {
              evidence: 'finance_payment_approval_rejected',
              to: 'reject_finance_payment',
              branchPolicy: 'finance_payment.approval_outcome'
            }
          ]
        }
      },
      {
        key: 'approve_finance_payment',
        type: 'domain_command',
        ownerPool: null,
        action: 'OperationalFactUsecase.ApproveFinancePaymentForProcessCommand',
        permission: [
          'workflow.task.approve'
        ],
        ports: {
          businessRefType: 'finance_payment',
          input: {
            kind: 'handoff',
            evidence: 'finance_payment_approval_authorized'
          },
          outputs: [
            {
              evidence: 'finance_payment_approved',
              to: 'finance_payment_execution'
            }
          ]
        }
      },
      {
        key: 'finance_payment_execution',
        type: 'human_task',
        ownerPool: 'finance',
        action: null,
        permission: [
          'workflow.task.complete'
        ],
        ports: {
          businessRefType: 'finance_payment',
          input: {
            kind: 'handoff',
            evidence: 'finance_payment_approved'
          },
          outputs: [
            {
              evidence: 'finance_payment_execution_task_done',
              to: 'post_finance_payment'
            }
          ]
        }
      },
      {
        key: 'post_finance_payment',
        type: 'domain_command',
        ownerPool: 'finance',
        action: 'OperationalFactUsecase.PostFinancePaymentForProcessCommand',
        permission: [
          'finance.payment.post'
        ],
        ports: {
          businessRefType: 'finance_payment',
          input: {
            kind: 'handoff',
            evidence: 'finance_payment_execution_task_done'
          },
          outputs: [
            {
              evidence: 'finance_payment_posted',
              to: 'end'
            }
          ]
        }
      },
      {
        key: 'end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'finance_payment',
          input: {
            kind: 'handoff',
            evidence: 'finance_payment_posted'
          },
          outputs: []
        }
      },
      {
        key: 'reject_finance_payment',
        type: 'domain_command',
        ownerPool: null,
        action: 'OperationalFactUsecase.RejectFinancePaymentForProcessCommand',
        permission: [
          'workflow.task.reject'
        ],
        ports: {
          businessRefType: 'finance_payment',
          input: {
            kind: 'handoff',
            evidence: 'finance_payment_approval_rejected'
          },
          outputs: [
            {
              evidence: 'finance_payment_rejection_applied',
              to: 'rejected_end'
            }
          ]
        }
      },
      {
        key: 'rejected_end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'finance_payment',
          input: {
            kind: 'handoff',
            evidence: 'finance_payment_rejection_applied'
          },
          outputs: []
        }
      }
    ],
    edges: [
      {
        from: 'finance_payment_approval',
        to: 'approve_finance_payment',
        evidence: 'finance_payment_approval_authorized',
        branchPolicy: 'finance_payment.approval_outcome'
      },
      {
        from: 'finance_payment_approval',
        to: 'reject_finance_payment',
        evidence: 'finance_payment_approval_rejected',
        branchPolicy: 'finance_payment.approval_outcome'
      },
      {
        from: 'approve_finance_payment',
        to: 'finance_payment_execution',
        evidence: 'finance_payment_approved'
      },
      {
        from: 'finance_payment_execution',
        to: 'post_finance_payment',
        evidence: 'finance_payment_execution_task_done'
      },
      {
        from: 'post_finance_payment',
        to: 'end',
        evidence: 'finance_payment_posted'
      },
      {
        from: 'reject_finance_payment',
        to: 'rejected_end',
        evidence: 'finance_payment_rejection_applied'
      }
    ]
  },
  {
    key: 'inventory_adjustment_approval/manual_adjustment_approval',
    processKey: 'inventory_adjustment_approval',
    processVersion: 'v1',
    variantKey: 'manual_adjustment_approval',
    businessRefType: 'inventory_operation',
    nodes: [
      {
        key: 'submit_inventory_adjustment',
        type: 'domain_command',
        ownerPool: null,
        action: 'InventoryUsecase.SubmitInventoryOperationForProcessCommand',
        permission: [
          'warehouse.adjustment.create'
        ],
        ports: {
          businessRefType: 'inventory_operation',
          input: {
            kind: 'business_source'
          },
          outputs: [
            {
              evidence: 'inventory_adjustment_submitted',
              to: 'inventory_adjustment_approval'
            }
          ]
        }
      },
      {
        key: 'inventory_adjustment_approval',
        type: 'approval',
        ownerPool: 'boss',
        action: null,
        permission: [
          'warehouse.adjustment.approve'
        ],
        ports: {
          businessRefType: 'inventory_operation',
          input: {
            kind: 'handoff',
            evidence: 'inventory_adjustment_submitted'
          },
          outputs: [
            {
              evidence: 'inventory_adjustment_approval_authorized',
              to: 'approve_inventory_adjustment',
              branchPolicy: 'inventory_adjustment.approval_outcome'
            },
            {
              evidence: 'inventory_adjustment_approval_rejected',
              to: 'reject_inventory_adjustment',
              branchPolicy: 'inventory_adjustment.approval_outcome'
            }
          ]
        }
      },
      {
        key: 'approve_inventory_adjustment',
        type: 'domain_command',
        ownerPool: null,
        action: 'InventoryUsecase.ApproveInventoryOperationForProcessCommand',
        permission: [
          'workflow.task.approve'
        ],
        ports: {
          businessRefType: 'inventory_operation',
          input: {
            kind: 'handoff',
            evidence: 'inventory_adjustment_approval_authorized'
          },
          outputs: [
            {
              evidence: 'inventory_adjustment_approved',
              to: 'inventory_adjustment_execution'
            }
          ]
        }
      },
      {
        key: 'inventory_adjustment_execution',
        type: 'human_task',
        ownerPool: 'warehouse',
        action: null,
        permission: [
          'workflow.task.complete'
        ],
        ports: {
          businessRefType: 'inventory_operation',
          input: {
            kind: 'handoff',
            evidence: 'inventory_adjustment_approved'
          },
          outputs: [
            {
              evidence: 'inventory_adjustment_execution_task_done',
              to: 'post_inventory_adjustment'
            }
          ]
        }
      },
      {
        key: 'post_inventory_adjustment',
        type: 'domain_command',
        ownerPool: 'warehouse',
        action: 'InventoryUsecase.PostInventoryOperationForProcessCommand',
        permission: [
          'warehouse.adjustment.create'
        ],
        ports: {
          businessRefType: 'inventory_operation',
          input: {
            kind: 'handoff',
            evidence: 'inventory_adjustment_execution_task_done'
          },
          outputs: [
            {
              evidence: 'inventory_adjustment_posted',
              to: 'end'
            }
          ]
        }
      },
      {
        key: 'end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'inventory_operation',
          input: {
            kind: 'handoff',
            evidence: 'inventory_adjustment_posted'
          },
          outputs: []
        }
      },
      {
        key: 'reject_inventory_adjustment',
        type: 'domain_command',
        ownerPool: null,
        action: 'InventoryUsecase.RejectInventoryOperationForProcessCommand',
        permission: [
          'workflow.task.reject'
        ],
        ports: {
          businessRefType: 'inventory_operation',
          input: {
            kind: 'handoff',
            evidence: 'inventory_adjustment_approval_rejected'
          },
          outputs: [
            {
              evidence: 'inventory_adjustment_rejection_applied',
              to: 'rejected_end'
            }
          ]
        }
      },
      {
        key: 'rejected_end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'inventory_operation',
          input: {
            kind: 'handoff',
            evidence: 'inventory_adjustment_rejection_applied'
          },
          outputs: []
        }
      }
    ],
    edges: [
      {
        from: 'submit_inventory_adjustment',
        to: 'inventory_adjustment_approval',
        evidence: 'inventory_adjustment_submitted'
      },
      {
        from: 'inventory_adjustment_approval',
        to: 'approve_inventory_adjustment',
        evidence: 'inventory_adjustment_approval_authorized',
        branchPolicy: 'inventory_adjustment.approval_outcome'
      },
      {
        from: 'inventory_adjustment_approval',
        to: 'reject_inventory_adjustment',
        evidence: 'inventory_adjustment_approval_rejected',
        branchPolicy: 'inventory_adjustment.approval_outcome'
      },
      {
        from: 'approve_inventory_adjustment',
        to: 'inventory_adjustment_execution',
        evidence: 'inventory_adjustment_approved'
      },
      {
        from: 'inventory_adjustment_execution',
        to: 'post_inventory_adjustment',
        evidence: 'inventory_adjustment_execution_task_done'
      },
      {
        from: 'post_inventory_adjustment',
        to: 'end',
        evidence: 'inventory_adjustment_posted'
      },
      {
        from: 'reject_inventory_adjustment',
        to: 'rejected_end',
        evidence: 'inventory_adjustment_rejection_applied'
      }
    ]
  },
  {
    key: 'production_exception_approval/exception_decision_approval',
    processKey: 'production_exception_approval',
    processVersion: 'v1',
    variantKey: 'exception_decision_approval',
    businessRefType: 'production_exception_decision',
    nodes: [
      {
        key: 'production_exception_decision_approval',
        type: 'approval',
        ownerPool: 'boss',
        action: null,
        permission: [
          'production.exception.approve'
        ],
        ports: {
          businessRefType: 'production_exception_decision',
          input: {
            kind: 'business_source'
          },
          outputs: [
            {
              evidence: 'production_exception_approval_authorized',
              to: 'approve_production_exception',
              branchPolicy: 'production_exception.approval_outcome'
            },
            {
              evidence: 'production_exception_approval_rejected',
              to: 'reject_production_exception',
              branchPolicy: 'production_exception.approval_outcome'
            }
          ]
        }
      },
      {
        key: 'approve_production_exception',
        type: 'domain_command',
        ownerPool: null,
        action: 'OperationalFactUsecase.ApproveProductionExceptionForProcessCommand',
        permission: [
          'workflow.task.approve'
        ],
        ports: {
          businessRefType: 'production_exception_decision',
          input: {
            kind: 'handoff',
            evidence: 'production_exception_approval_authorized'
          },
          outputs: [
            {
              evidence: 'production_wip_exception_approved',
              to: 'production_exception_execution',
              branchPolicy: 'production_exception.execution_route'
            },
            {
              evidence: 'production_stock_exception_approved',
              to: 'warehouse_exception_execution',
              branchPolicy: 'production_exception.execution_route'
            },
            {
              evidence: 'production_over_issue_authorized',
              to: 'over_issue_end',
              branchPolicy: 'production_exception.execution_route'
            }
          ]
        }
      },
      {
        key: 'production_exception_execution',
        type: 'human_task',
        ownerPool: 'production',
        action: null,
        permission: [
          'workflow.task.complete'
        ],
        ports: {
          businessRefType: 'production_exception_decision',
          input: {
            kind: 'handoff',
            evidence: 'production_wip_exception_approved'
          },
          outputs: [
            {
              evidence: 'production_wip_execution_task_done',
              to: 'execute_production_exception'
            }
          ]
        }
      },
      {
        key: 'execute_production_exception',
        type: 'domain_command',
        ownerPool: 'production',
        action: 'OperationalFactUsecase.ExecuteProductionExceptionForProcessCommand',
        permission: [
          'production.exception.execute'
        ],
        ports: {
          businessRefType: 'production_exception_decision',
          input: {
            kind: 'handoff',
            evidence: 'production_wip_execution_task_done'
          },
          outputs: [
            {
              evidence: 'production_wip_exception_executed',
              to: 'end'
            }
          ]
        }
      },
      {
        key: 'end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'production_exception_decision',
          input: {
            kind: 'handoff',
            evidence: 'production_wip_exception_executed'
          },
          outputs: []
        }
      },
      {
        key: 'reject_production_exception',
        type: 'domain_command',
        ownerPool: null,
        action: 'OperationalFactUsecase.RejectProductionExceptionForProcessCommand',
        permission: [
          'workflow.task.reject'
        ],
        ports: {
          businessRefType: 'production_exception_decision',
          input: {
            kind: 'handoff',
            evidence: 'production_exception_approval_rejected'
          },
          outputs: [
            {
              evidence: 'production_exception_rejection_applied',
              to: 'rejected_end'
            }
          ]
        }
      },
      {
        key: 'rejected_end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'production_exception_decision',
          input: {
            kind: 'handoff',
            evidence: 'production_exception_rejection_applied'
          },
          outputs: []
        }
      },
      {
        key: 'over_issue_end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'production_exception_decision',
          input: {
            kind: 'handoff',
            evidence: 'production_over_issue_authorized'
          },
          outputs: []
        }
      },
      {
        key: 'warehouse_exception_execution',
        type: 'human_task',
        ownerPool: 'warehouse',
        action: null,
        permission: [
          'workflow.task.complete'
        ],
        ports: {
          businessRefType: 'production_exception_decision',
          input: {
            kind: 'handoff',
            evidence: 'production_stock_exception_approved'
          },
          outputs: [
            {
              evidence: 'production_stock_execution_task_done',
              to: 'execute_warehouse_production_exception'
            }
          ]
        }
      },
      {
        key: 'execute_warehouse_production_exception',
        type: 'domain_command',
        ownerPool: 'warehouse',
        action: 'OperationalFactUsecase.ExecuteProductionExceptionForProcessCommand',
        permission: [
          'production.exception.execute'
        ],
        ports: {
          businessRefType: 'production_exception_decision',
          input: {
            kind: 'handoff',
            evidence: 'production_stock_execution_task_done'
          },
          outputs: [
            {
              evidence: 'production_stock_exception_executed',
              to: 'warehouse_exception_end'
            }
          ]
        }
      },
      {
        key: 'warehouse_exception_end',
        type: 'end',
        ownerPool: null,
        action: null,
        permission: [],
        ports: {
          businessRefType: 'production_exception_decision',
          input: {
            kind: 'handoff',
            evidence: 'production_stock_exception_executed'
          },
          outputs: []
        }
      }
    ],
    edges: [
      {
        from: 'production_exception_decision_approval',
        to: 'approve_production_exception',
        evidence: 'production_exception_approval_authorized',
        branchPolicy: 'production_exception.approval_outcome'
      },
      {
        from: 'production_exception_decision_approval',
        to: 'reject_production_exception',
        evidence: 'production_exception_approval_rejected',
        branchPolicy: 'production_exception.approval_outcome'
      },
      {
        from: 'approve_production_exception',
        to: 'production_exception_execution',
        evidence: 'production_wip_exception_approved',
        branchPolicy: 'production_exception.execution_route'
      },
      {
        from: 'approve_production_exception',
        to: 'warehouse_exception_execution',
        evidence: 'production_stock_exception_approved',
        branchPolicy: 'production_exception.execution_route'
      },
      {
        from: 'approve_production_exception',
        to: 'over_issue_end',
        evidence: 'production_over_issue_authorized',
        branchPolicy: 'production_exception.execution_route'
      },
      {
        from: 'production_exception_execution',
        to: 'execute_production_exception',
        evidence: 'production_wip_execution_task_done'
      },
      {
        from: 'execute_production_exception',
        to: 'end',
        evidence: 'production_wip_exception_executed'
      },
      {
        from: 'reject_production_exception',
        to: 'rejected_end',
        evidence: 'production_exception_rejection_applied'
      },
      {
        from: 'warehouse_exception_execution',
        to: 'execute_warehouse_production_exception',
        evidence: 'production_stock_execution_task_done'
      },
      {
        from: 'execute_warehouse_production_exception',
        to: 'warehouse_exception_end',
        evidence: 'production_stock_exception_executed'
      }
    ]
  }
]
