package data

import (
	"server/internal/biz"
	"server/internal/data/model/ent"
)

func applyBOMHeaderOptionalFields(update *ent.BOMHeaderUpdate, in *biz.BOMHeaderUpdate) {
	replaceOptional(in.SourceOrderNo, update.SetSourceOrderNo, update.ClearSourceOrderNo)
	replaceOptional(in.QuantityText, update.SetQuantityText, update.ClearQuantityText)
	replaceOptional(in.SpareText, update.SetSpareText, update.ClearSpareText)
	replaceOptional(in.PrintDate, update.SetPrintDate, update.ClearPrintDate)
	replaceOptional(in.Designer, update.SetDesigner, update.ClearDesigner)
	replaceOptional(in.Maker, update.SetMaker, update.ClearMaker)
	replaceOptional(in.Auditor, update.SetAuditor, update.ClearAuditor)
	replaceOptional(in.HairDirection, update.SetHairDirection, update.ClearHairDirection)
	replaceOptional(in.Note, update.SetNote, update.ClearNote)
}
