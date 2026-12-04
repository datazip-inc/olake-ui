package mock

import (
	"math"
	"net/http"
	"strings"
)

// column is one field of a seeded table's schema.
type column struct {
	name, kind string
	required   bool
}

// parseColumns reads a profile's "name:type, name:type!" list; ! marks a required column.
func parseColumns(spec string) []column {
	var columns []column
	for _, part := range strings.Split(spec, ", ") {
		name, kind, _ := strings.Cut(part, ":")
		kind, required := strings.CutSuffix(kind, "!")
		columns = append(columns, column{name: name, kind: kind, required: required})
	}
	return columns
}

// tableDetails is GET .../{table}/details: today's sections plus the health section (API 3 + 7).
type tableDetails struct {
	TableType           string            `json:"tableType"`
	TableIdentifier     tableIdentifier   `json:"tableIdentifier"`
	Schema              []schemaField     `json:"schema"`
	PkList              []schemaField     `json:"pkList"`
	PartitionColumnList []partitionField  `json:"partitionColumnList"`
	Properties          map[string]string `json:"properties"`
	BaseMetrics         baseMetrics       `json:"baseMetrics"`
	TableSummary        tableSummary      `json:"tableSummary"`
	BaseLocation        string            `json:"baseLocation"`
	CreateTime          int64             `json:"createTime"`
	Comment             *string           `json:"comment"`
	Health              healthSection     `json:"health"`
}

type tableIdentifier struct {
	Catalog   string `json:"catalog"`
	Database  string `json:"database"`
	TableName string `json:"tableName"`
}

type schemaField struct {
	FieldID  int     `json:"fieldId"`
	Field    string  `json:"field"`
	Type     string  `json:"type"`
	Required bool    `json:"required"`
	Comment  *string `json:"comment"`
}

type partitionField struct {
	Field         string `json:"field"`
	SourceField   string `json:"sourceField"`
	Transform     string `json:"transform"`
	FieldID       int    `json:"fieldId"`
	SourceFieldID int    `json:"sourceFieldId"`
}

type baseMetrics struct {
	LastCommitTime  int64  `json:"lastCommitTime"`
	TotalSize       string `json:"totalSize"`
	AverageFileSize string `json:"averageFileSize"`
	FileCount       int64  `json:"fileCount"`
	BaseWatermark   *int64 `json:"baseWatermark"`
}

// tableSummary is the legacy block the Tables page of today reads.
type tableSummary struct {
	File                  int64  `json:"file"`
	Size                  string `json:"size"`
	AverageFile           string `json:"averageFile"`
	TableFormat           string `json:"tableFormat"`
	Records               int64  `json:"records"`
	OptimizingStatus      string `json:"optimizingStatus"`
	HealthScore           int    `json:"healthScore"`
	SmallFileScore        int    `json:"smallFileScore"`
	EqualityDeleteScore   int    `json:"equalityDeleteScore"`
	PositionalDeleteScore int    `json:"positionalDeleteScore"`
}

// healthSection is the health block of /details and the answer of a health refresh.
type healthSection struct {
	Score      *int          `json:"score"`
	Status     string        `json:"status"`
	SnapshotID *string       `json:"snapshotId"`
	CheckedAt  *int64        `json:"checkedAt"`
	Checks     []checkResult `json:"checks"`
	Table      *healthTable  `json:"table"`
}

// healthTable holds the table metrics at the checked snapshot.
type healthTable struct {
	DataSize            int64 `json:"dataSize"`
	DataFiles           int64 `json:"dataFiles"`
	SmallFiles          int64 `json:"smallFiles"`
	EqualityDeleteFiles int64 `json:"equalityDeleteFiles"`
	PositionDeleteFiles int64 `json:"positionDeleteFiles"`
}

func (t *table) healthSection() healthSection {
	h := t.health()
	if h == nil {
		return healthSection{Status: tierNotDetermined, Checks: []checkResult{}}
	}
	pt := t.last()
	snapshotID, checkedAt := pt.id(), millis(t.checkedAt)
	return healthSection{
		Score: &h.score, Status: h.tier, SnapshotID: &snapshotID, CheckedAt: &checkedAt,
		Checks: h.checks,
		Table: &healthTable{
			DataSize: pt.c.dataBytes(), DataFiles: pt.c.dataFiles(), SmallFiles: pt.c.smallFiles(),
			EqualityDeleteFiles: pt.c.eqDeleteFiles, PositionDeleteFiles: pt.c.posDeleteFiles,
		},
	}
}

// partition is the day partition every seeded table has.
func (t *table) partition() partitionField {
	for i, col := range t.columns {
		if col.name == t.p.partitionBy {
			return partitionField{Field: col.name + "_day", SourceField: col.name, Transform: "day", FieldID: 1000, SourceFieldID: i + 1}
		}
	}
	return partitionField{}
}

// legacySummary fills today's tableSummary. Its three part scores follow the old 40 / 40 / 20
// formula; healthScore repeats the new score so both pages agree (-1 while not checked, as today).
func (t *table) legacySummary() tableSummary {
	c, sz := &t.last().c, sizesOf(t.props)
	files, size := c.dataFiles()+c.eqDeleteFiles+c.posDeleteFiles, c.dataBytes()+c.deleteBytes()
	summary := tableSummary{
		File: files, Size: formatBytes(size), AverageFile: formatBytes(size / max(files, 1)),
		TableFormat: "Iceberg(V2)", Records: c.records, OptimizingStatus: "IDLE", HealthScore: -1,
	}
	if h := t.health(); h != nil {
		averageFile := math.Min(float64(c.dataBytes())/float64(max(c.dataFiles(), 1)), float64(sz.minTarget))
		summary.HealthScore = h.score
		summary.SmallFileScore = int(math.Ceil(40 * averageFile / float64(sz.minTarget)))
		summary.EqualityDeleteScore = int(math.Ceil(40 - 40*math.Min(ratio(c.eqDeleteRows, c.records), 0.1)/0.1))
		summary.PositionalDeleteScore = int(math.Ceil(20 - 20*math.Min(ratio(c.posDeleteRows, c.records), 0.2)/0.2))
	}
	return summary
}

// API 3 + 7: GET .../{table}/details
func (f *fusion) getTableDetails(w http.ResponseWriter, _ *http.Request, t *table) {
	schema := make([]schemaField, len(t.columns))
	for i, col := range t.columns {
		schema[i] = schemaField{FieldID: i + 1, Field: col.name, Type: col.kind, Required: col.required}
	}
	summary := t.legacySummary()

	ok(w, tableDetails{
		TableType:           "ICEBERG",
		TableIdentifier:     tableIdentifier{Catalog: t.catalog, Database: t.db, TableName: t.name},
		Schema:              schema,
		PkList:              []schemaField{},
		PartitionColumnList: []partitionField{t.partition()},
		Properties:          t.props,
		BaseMetrics: baseMetrics{
			LastCommitTime: millis(t.last().at), TotalSize: summary.Size, AverageFileSize: summary.AverageFile, FileCount: summary.File,
		},
		TableSummary: summary,
		BaseLocation: t.location,
		CreateTime:   millis(t.created),
		Health:       t.healthSection(),
	})
}

// refreshResult is the answer of POST .../{table}/health/refresh (API 6).
type refreshResult struct {
	Refreshing bool           `json:"refreshing"`
	Health     *healthSection `json:"health"`
}

// API 6: checks the table now. A new ingestion commit has landed since the last check, so the
// answer moves; the slow table never finishes within the 10 s and reports that it is still checking.
func (f *fusion) refreshHealth(w http.ResponseWriter, _ *http.Request, t *table) {
	if t.p.slow {
		ok(w, refreshResult{Refreshing: true})
		return
	}
	now := f.now()
	t.ingest(now)
	t.checkedAt = now
	section := t.healthSection()
	ok(w, refreshResult{Health: &section})
}
