package mock

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const testRows = 1_000_000

// cleanTable is 100 full-size files with no deletes: latency 1x, score 100.
func cleanTable() counts {
	return counts{fullFiles: 100, fullBytes: 100 * defaultTargetSize, records: testRows}
}

func TestExtraLatency(t *testing.T) {
	cases := []struct {
		name  string
		curve []curvePoint
		value float64
		want  float64
	}{
		{"equality at a measured point", equalityCurve, 0.01, 0.28},
		{"equality between two points", equalityCurve, 0.03, 0.42 + 0.55/3},
		{"equality below the first point", equalityCurve, 0.0025, 0.115},
		{"equality flat after the last point", equalityCurve, 0.5, 6.54},
		{"position free up to 2%", positionCurve, 0.02, 0},
		{"position plateau between 5% and 10%", positionCurve, 0.08, 0.05},
		{"position flat after 40%", positionCurve, 0.9, 0.24},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assert.InDelta(t, tc.want, extraLatency(tc.curve, tc.value), 1e-9)
		})
	}
}

// the contract's worked examples
func TestScoreExamples(t *testing.T) {
	sz := sizesOf(nil)
	require.Equal(t, sizes{target: 128 * mb, fragment: 16 * mb, minTarget: 96 * mb}, sz)

	// every file of size fileMB, so all of them are fragments
	allFragments := func(fileMB int64) counts {
		return counts{fragments: 1280, fragmentBytes: 1280 * fileMB * mb, records: testRows}
	}
	withDeletes := func(c counts, equality, position float64) counts {
		c.eqDeleteRows, c.posDeleteRows = int64(equality*testRows), int64(position*testRows)
		return c
	}

	cases := []struct {
		name  string
		c     counts
		score int
		tier  string
	}{
		{"clean table", cleanTable(), 100, tierHealthy},
		{"position deletes 2%", withDeletes(cleanTable(), 0, 0.02), 100, tierHealthy},
		// 10% is the position check's critical limit, which keeps a 95 out of Healthy
		{"position deletes 10%", withDeletes(cleanTable(), 0, 0.10), 95, levelWarning},
		{"position deletes 20%", withDeletes(cleanTable(), 0, 0.20), 89, levelWarning},
		{"position deletes 40%", withDeletes(cleanTable(), 0, 0.40), 81, levelWarning},
		{"every file 8 MB: 1.54x", allFragments(8), 65, levelWarning},
		{"every file 1 MB: 5.57x", allFragments(1), 18, levelCritical},
		{"equality 1% + position 20% + 8 MB files: 1.94x", withDeletes(allFragments(8), 0.01, 0.20), 52, levelWarning},
		{"equality deletes 5%: 1.97x", withDeletes(cleanTable(), 0.05, 0), 51, levelWarning},
		{"equality deletes 10%: 2.9x", withDeletes(cleanTable(), 0.10, 0), 34, levelCritical},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := assess(&tc.c, sz)
			assert.Equal(t, tc.score, got.score)
			assert.Equal(t, tc.tier, got.tier)
		})
	}
}

// "Several problems at once": 14 + 6 + 28 points lost add up to 100 - 52
func TestPointsLostExample(t *testing.T) {
	c := counts{fragments: 1280, fragmentBytes: 1280 * 8 * mb, records: testRows, eqDeleteRows: testRows / 100, posDeleteRows: testRows / 5}
	got := assess(&c, sizesOf(nil))

	require.Len(t, got.checks, checkCount)
	lost := map[string]int{}
	for _, check := range got.checks {
		lost[check.Check] = check.PointsLost
	}
	assert.Equal(t, map[string]int{checkFragments: 28, checkUndersized: 0, checkEqualityDeletes: 14, checkPositionDeletes: 6, checkSnapshotBuildup: 0}, lost)
}

func TestPointsLostAddUp(t *testing.T) {
	for score := 0; score <= 100; score += 7 {
		for _, extras := range [][checkCount]float64{
			{0.31, 0.02, 0.4, 0.05, 0.01},
			{1, 1, 1, 1, 1},
			{0, 0, 0.000001, 0, 0},
			{3.2, 0, 0, 0.12, 0.02},
		} {
			lost := pointsLost(score, &extras)
			sum := 0
			for _, points := range lost {
				sum += points
			}
			assert.Equal(t, 100-score, sum, "score %d extras %v", score, extras)
		}
	}
	assert.Equal(t, [checkCount]int{}, pointsLost(100, &[checkCount]float64{}), "a clean table loses nothing")
}

func TestCheckLevels(t *testing.T) {
	sz := sizesOf(nil)
	status := func(c counts) map[string]string {
		levels := map[string]string{}
		for _, check := range assess(&c, sz).checks {
			levels[check.Check] = check.Status
		}
		return levels
	}
	// 100 data files of which some are small, so shares read as percentages
	files := func(fragments, undersized int64) counts {
		c := cleanTable()
		c.fullFiles -= fragments + undersized
		c.fragments, c.fragmentBytes = fragments, fragments*8*mb
		c.undersized, c.undersizedBytes = undersized, undersized*48*mb
		return c
	}
	deletes := func(eqRows, eqFiles, posRows int64) counts {
		c := cleanTable()
		c.eqDeleteRows, c.eqDeleteFiles, c.posDeleteRows = eqRows, eqFiles, posRows
		return c
	}

	cases := []struct {
		name  string
		c     counts
		check string
		want  string
	}{
		{"fragments under 20%", files(19, 0), checkFragments, levelOK},
		{"fragments at 20%", files(20, 0), checkFragments, levelWarning},
		{"fragments at 50%", files(50, 0), checkFragments, levelCritical},
		{"undersized has no warning limit", files(0, 49), checkUndersized, levelOK},
		{"undersized at 50%", files(0, 50), checkUndersized, levelCritical},
		{"equality under 1% of rows", deletes(9_999, 1, 0), checkEqualityDeletes, levelOK},
		{"equality at 1% of rows", deletes(10_000, 1, 0), checkEqualityDeletes, levelWarning},
		{"equality at 5% of rows", deletes(50_000, 1, 0), checkEqualityDeletes, levelCritical},
		{"equality files at 10% of data files", deletes(10, 10, 0), checkEqualityDeletes, levelCritical},
		{"position under 2%", deletes(0, 0, 19_999), checkPositionDeletes, levelOK},
		{"position at 2%", deletes(0, 0, 20_000), checkPositionDeletes, levelWarning},
		{"position at 10%", deletes(0, 0, 100_000), checkPositionDeletes, levelCritical},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assert.Equal(t, tc.want, status(tc.c)[tc.check])
		})
	}

	// 12 delete files is minor's trigger: a warning even with almost no deleted rows
	many := cleanTable()
	many.fullFiles, many.fullBytes = 1000, 1000*defaultTargetSize
	many.eqDeleteRows, many.eqDeleteFiles = 10, 12
	assert.Equal(t, levelWarning, status(many)[checkEqualityDeletes])
}

func TestTiers(t *testing.T) {
	cases := []struct {
		score    int
		critical bool
		want     string
	}{
		{100, false, tierHealthy},
		{80, false, tierHealthy},
		{80, true, levelWarning},
		{79, false, levelWarning},
		{50, true, levelWarning},
		{49, false, levelCritical},
	}
	for _, tc := range cases {
		assert.Equal(t, tc.want, tierOf(tc.score, tc.critical), "score %d critical %v", tc.score, tc.critical)
	}

	// snapshot buildup costs little, but a critical one keeps a 98 out of Healthy
	c := cleanTable()
	c.expirable = buildupCritical
	got := assess(&c, sizesOf(nil))
	assert.Equal(t, 98, got.score)
	assert.Equal(t, levelWarning, got.tier)
	assert.Equal(t, levelCritical, got.checks[idxBuildup].Status)
	assert.Equal(t, 2, got.checks[idxBuildup].PointsLost)
}

// the contract's buildup curve: under 1.01x below the limit, 1.02x once flagged, the line after
func TestBuildupExtra(t *testing.T) {
	cases := []struct {
		snapshots float64
		want      float64
	}{
		{0, 0}, {600, 0.003}, {999, 0.004995},
		{1000, 0.02}, {4000, 0.02},
		{10000, 0.05}, {20000, 0.10},
	}
	for _, tc := range cases {
		assert.InDelta(t, tc.want, buildupExtra(tc.snapshots), 1e-9, "%v snapshots", tc.snapshots)
	}
}

func TestBuildupReasons(t *testing.T) {
	c := cleanTable()
	c.expirable = 1200
	assert.Equal(t, "1,200 snapshots are older than the keep time; warning limit is 1,000. Every query loads them with the table metadata. Snapshot expiry removes them.",
		buildupReason(&c, levelWarning))
	c.expirable = 12480
	assert.Equal(t, "12,480 snapshots are older than the keep time; critical limit is 4,000. Every query loads them with the table metadata. Snapshot expiry removes them.",
		buildupReason(&c, levelCritical))
}

func TestReasons(t *testing.T) {
	// the contract's API 3 example, with 9 equality-delete files instead of its 46: 46 files on 99
	// data files is past the "files at 10% of data files" critical limit the same contract sets
	c := counts{
		fragments: 21, fragmentBytes: 21 * 8 * mb, undersized: 37, undersizedBytes: 37 * 48 * mb, fullFiles: 41, fullBytes: 41 * defaultTargetSize,
		records: testRows, eqDeleteRows: 30_000, eqDeleteFiles: 9, posDeleteRows: 10_000, posDeleteFiles: 7,
	}
	reasons := map[string]string{}
	for _, check := range assess(&c, sizesOf(nil)).checks {
		reasons[check.Check] = check.Reason
	}
	assert.Equal(t, map[string]string{
		checkFragments:       "21% of data files are fragments (21 of 99 files at 16 MB or less); warning limit is 20%. Each one is a file every query has to open. Lite runs merge them.",
		checkUndersized:      "37% of data files are undersized; under the 50% critical limit.",
		checkSnapshotBuildup: "0 snapshots are older than the keep time; under the 1,000 warning limit.",
		checkEqualityDeletes: "Equality deletes are 3% of rows (9 files); warning limit is 1%. Every query has to match rows against the deleted keys. Full runs fold them into data files.",
		checkPositionDeletes: "Position deletes are 1% of rows (7 files); under the 2% warning limit.",
	}, reasons)

	c.undersized, c.undersizedBytes, c.posDeleteRows = 137, 137*48*mb, 120_000
	for _, check := range assess(&c, sizesOf(nil)).checks {
		reasons[check.Check] = check.Reason
	}
	assert.Equal(t, "69% of data files are undersized and can be merged (137 files of 16 MB–96 MB); critical limit is 50%. Queries open more files than needed. Medium runs rewrite them.", reasons[checkUndersized])
	assert.Equal(t, "Position deletes are 12% of rows (7 files); critical limit is 10%. Queries skip these rows by position. Medium and Full runs apply them.", reasons[checkPositionDeletes])

	// the limit named in the text is the one that was crossed
	c.eqDeleteRows, c.eqDeleteFiles = 100, 46
	_, crossed := c.equalityLevel(ratio(c.eqDeleteRows, c.records))
	assert.Equal(t, "delete files at 10% of data files", crossed)
	c.fullFiles, c.eqDeleteFiles = 1000, 12
	_, crossed = c.equalityLevel(ratio(c.eqDeleteRows, c.records))
	assert.Equal(t, "12 files", crossed)
}
