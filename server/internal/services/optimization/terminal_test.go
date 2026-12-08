package optimization

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestCreateAlterQuery(t *testing.T) {
	tests := []struct {
		name       string
		database   string
		table      string
		properties map[string]string
		want       string
	}{
		{
			name:       "plain names",
			database:   "sales",
			table:      "orders",
			properties: map[string]string{"self-optimizing.enabled": "true"},
			want:       "ALTER TABLE `sales`.`orders` SET TBLPROPERTIES ('self-optimizing.enabled'='true');",
		},
		{
			name:       "name with a dash and a reserved word",
			database:   "raw-data",
			table:      "order",
			properties: map[string]string{"self-optimizing.enabled": "true"},
			want:       "ALTER TABLE `raw-data`.`order` SET TBLPROPERTIES ('self-optimizing.enabled'='true');",
		},
		{
			name:       "nested namespace",
			database:   "a.b",
			table:      "orders",
			properties: map[string]string{"self-optimizing.enabled": "true"},
			want:       "ALTER TABLE `a`.`b`.`orders` SET TBLPROPERTIES ('self-optimizing.enabled'='true');",
		},
		{
			name:       "backtick in a name",
			database:   "sales",
			table:      "or`ders",
			properties: map[string]string{"self-optimizing.enabled": "true"},
			want:       "ALTER TABLE `sales`.`or``ders` SET TBLPROPERTIES ('self-optimizing.enabled'='true');",
		},
		{
			name:       "single quote and backslash in a value",
			database:   "sales",
			table:      "orders",
			properties: map[string]string{"snapshot.keep.duration": `7'd\`},
			want:       "ALTER TABLE `sales`.`orders` SET TBLPROPERTIES ('snapshot.keep.duration'='7\\'d\\\\');",
		},
		{
			name:     "keys in sorted order",
			database: "sales",
			table:    "orders",
			properties: map[string]string{
				"snapshot-expire.enabled":            "true",
				"self-optimizing.minor.trigger.cron": "0 * * * *",
				"self-optimizing.enabled":            "true",
				"self-optimizing.target-size":        "134217728",
				"snapshot.keep.min-count":            "5",
				"self-optimizing.major.trigger.cron": "",
				"self-optimizing.full.trigger.cron":  "0 0 * * 0",
				"snapshot-expire.trigger.cron":       "0 2 * * *",
				"snapshot.keep.duration":             "7d",
			},
			want: "ALTER TABLE `sales`.`orders` SET TBLPROPERTIES (" +
				"'self-optimizing.enabled'='true', " +
				"'self-optimizing.full.trigger.cron'='0 0 * * 0', " +
				"'self-optimizing.major.trigger.cron'='', " +
				"'self-optimizing.minor.trigger.cron'='0 * * * *', " +
				"'self-optimizing.target-size'='134217728', " +
				"'snapshot-expire.enabled'='true', " +
				"'snapshot-expire.trigger.cron'='0 2 * * *', " +
				"'snapshot.keep.duration'='7d', " +
				"'snapshot.keep.min-count'='5');",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, createAlterQuery(tt.database, tt.table, tt.properties))
		})
	}
}
