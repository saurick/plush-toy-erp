package data

import (
	"context"
	stdsql "database/sql"

	"server/internal/data/model/ent"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
)

// Ent UpdateOne asks for a graph transaction. The caller already owns the SQL
// transaction and commits only once after the complete business command.
type transactionEntDriver struct{ *entsql.Driver }

func (driver transactionEntDriver) Tx(context.Context) (dialect.Tx, error) {
	return dialect.NopTx(driver.Driver), nil
}

func (transactionEntDriver) Close() error { return nil }

func newTransactionEntClient(sqlDialect string, tx *stdsql.Tx) *ent.Client {
	return newBusinessEntClient(ent.Driver(transactionEntDriver{entsql.NewDriver(sqlDialect, entsql.Conn{ExecQuerier: tx})}))
}
