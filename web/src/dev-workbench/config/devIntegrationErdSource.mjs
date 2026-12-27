import purchaseSchema from '../../../../server/docs/database/销售与采购.md?raw'
import inventorySchema from '../../../../server/docs/database/库存与质检.md?raw'
import financeSchema from '../../../../server/docs/database/出货与财务.md?raw'
import { buildIntegrationERD } from './devIntegrationArchitecture.mjs'

export const integrationERD = buildIntegrationERD({
  'server/docs/database/销售与采购.md': purchaseSchema,
  'server/docs/database/库存与质检.md': inventorySchema,
  'server/docs/database/出货与财务.md': financeSchema,
})
