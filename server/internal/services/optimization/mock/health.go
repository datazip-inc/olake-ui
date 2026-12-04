package mock

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
)

// the health score of API_CONTRACT.md ("New formula"): a table's speed relative to a clean copy.
// Each check adds a delay to a query, latency = 1 + sum of delays, score = 100 / latency.

const (
	checkFragments       = "FRAGMENTS"
	checkUndersized      = "UNDERSIZED_FILES"
	checkEqualityDeletes = "EQUALITY_DELETES"
	checkPositionDeletes = "POSITION_DELETES"
	checkSnapshotBuildup = "SNAPSHOT_BUILDUP"

	levelOK       = "OK"
	levelWarning  = "WARNING"
	levelCritical = "CRITICAL"

	// table tiers; Warning and Critical share their names with the check levels
	tierHealthy       = "HEALTHY"
	tierNotDetermined = "NOT_DETERMINED"
)

// limits and sizes, the contract's defaults
const (
	fragmentsWarning      = 0.20
	fragmentsCritical     = 0.50
	undersizedCritical    = 0.50
	equalityWarning       = 0.01
	equalityCritical      = 0.05
	equalityWarningFiles  = 12   // minor's trigger
	equalityCriticalFiles = 0.10 // delete files as a share of data files
	positionWarning       = 0.02
	positionCritical      = 0.10
	buildupWarning        = 1000 // snapshots older than the keep time
	buildupCritical       = 4000

	// snapshot buildup: every 1,000 snapshots add 0.03 s to the 6 s reference query, and a table
	// past the Warning limit costs at least 1.02x (2 points)
	buildupSecondsPerThousand = 0.03
	referenceQuerySeconds     = 6
	buildupFlaggedExtra       = 0.02

	extraFileCost     = 0.036 // latency added per extra file, relative to the files at target size
	defaultTargetSize = 128 << 20
	fragmentRatio     = 8    // fragment size = target size / 8
	minTargetRatio    = 0.75 // undersized up to target size * 0.75
)

// positions in the per-check arrays, in the order health.checks lists them
const (
	idxFragments = iota
	idxUndersized
	idxEquality
	idxPosition
	idxBuildup
	checkCount
)

type curvePoint struct{ value, latency float64 }

// measured degradation curves from the contract's "Low-level details"
var (
	equalityCurve = []curvePoint{{0, 1}, {0.005, 1.23}, {0.01, 1.28}, {0.02, 1.42}, {0.05, 1.97}, {0.10, 2.9}, {0.20, 7.54}}
	positionCurve = []curvePoint{{0, 1}, {0.02, 1}, {0.05, 1.05}, {0.10, 1.05}, {0.20, 1.12}, {0.40, 1.24}}
)

// extraLatency reads a check's added latency off its curve: a straight line between two measured
// points and flat after the last one.
func extraLatency(curve []curvePoint, value float64) float64 {
	last := curve[len(curve)-1]
	if value >= last.value {
		return last.latency - 1
	}
	for i := 1; i < len(curve); i++ {
		lo, hi := curve[i-1], curve[i]
		if value <= hi.value {
			return lo.latency + (value-lo.value)/(hi.value-lo.value)*(hi.latency-lo.latency) - 1
		}
	}
	return 0
}

// buildupExtra is the latency snapshot buildup adds: a fixed time per query that grows with the
// metadata file, so under 1.01x below the Warning limit, 1.02x from 1,000 to 4,000 snapshots
// (the floor once flagged), 1.05x at 10,000 and 1.10x at 20,000.
func buildupExtra(snapshots float64) float64 {
	extra := buildupSecondsPerThousand * snapshots / 1000 / referenceQuerySeconds
	if snapshots >= buildupWarning {
		return math.Max(extra, buildupFlaggedExtra)
	}
	return extra
}

// counts is what the health job tracks for a table: data files and bytes per size band, rows,
// deletes and the snapshots waiting for expiry.
type counts struct {
	fragments, fragmentBytes      int64 // data files at or under the fragment size
	undersized, undersizedBytes   int64 // above the fragment size, up to the min target size
	fullFiles, fullBytes          int64
	records                       int64
	eqDeleteRows, posDeleteRows   int64
	eqDeleteFiles, posDeleteFiles int64
	expirable                     int64 // snapshots older than the keep time
}

func (c *counts) dataFiles() int64  { return c.fragments + c.undersized + c.fullFiles }
func (c *counts) dataBytes() int64  { return c.fragmentBytes + c.undersizedBytes + c.fullBytes }
func (c *counts) smallFiles() int64 { return c.fragments + c.undersized }

func ratio(part, whole int64) float64 {
	if whole <= 0 {
		return 0
	}
	return math.Min(float64(part)/float64(whole), 1)
}

// sizes are the file size bands, derived from the table's optimizing settings so health and
// optimizing agree on what "small" means.
type sizes struct{ target, fragment, minTarget int64 }

func sizesOf(props map[string]string) sizes {
	target := int64(defaultTargetSize)
	if v, err := strconv.ParseInt(props[constants.OptTargetFileSize], 10, 64); err == nil && v > 0 {
		target = v
	}
	return sizes{target: target, fragment: target / fragmentRatio, minTarget: int64(float64(target) * minTargetRatio)}
}

// values returns what each check measures: a share of data files or rows, a count for buildup.
func (c *counts) values() [checkCount]float64 {
	return [checkCount]float64{
		idxFragments:  ratio(c.fragments, c.dataFiles()),
		idxUndersized: ratio(c.undersized, c.dataFiles()),
		idxEquality:   ratio(c.eqDeleteRows, c.records),
		idxPosition:   ratio(c.posDeleteRows, c.records),
		idxBuildup:    float64(c.expirable),
	}
}

// extras returns the latency each check adds on top of a clean table's 1x.
func (c *counts) extras(target int64) [checkCount]float64 {
	values := c.values()
	extras := [checkCount]float64{
		idxEquality: extraLatency(equalityCurve, values[idxEquality]),
		idxPosition: extraLatency(positionCurve, values[idxPosition]),
		idxBuildup:  buildupExtra(values[idxBuildup]),
	}
	// small files cost one more request per extra file, whatever their size:
	// extra files = files - their bytes / target size, relative to the files at target size
	if atTarget := float64(c.dataBytes()) / float64(target); atTarget > 0 {
		extras[idxFragments] = extraFileCost * extraFiles(c.fragments, c.fragmentBytes, target) / atTarget
		extras[idxUndersized] = extraFileCost * extraFiles(c.undersized, c.undersizedBytes, target) / atTarget
	}
	return extras
}

func extraFiles(files, bytes, target int64) float64 {
	return math.Max(float64(files)-float64(bytes)/float64(target), 0)
}

func scoreOf(extras *[checkCount]float64) int {
	latency := 1.0
	for _, extra := range extras {
		latency += extra
	}
	return int(math.Round(100 / latency))
}

func (c *counts) score(target int64) int {
	extras := c.extras(target)
	return scoreOf(&extras)
}

// pointsLost splits 100 - score between the checks by their share of the added latency. Shares
// are rounded with the largest-remainder method, so they add up to exactly 100 - score.
func pointsLost(score int, extras *[checkCount]float64) [checkCount]int {
	var lost [checkCount]int
	total := 0.0
	for _, extra := range extras {
		total += extra
	}
	if total <= 0 {
		return lost
	}

	remainders := make([]float64, checkCount)
	order := make([]int, checkCount)
	left := 100 - score
	for i, extra := range extras {
		share := float64(100-score) * extra / total
		lost[i] = int(share)
		remainders[i] = share - float64(lost[i])
		order[i] = i
		left -= lost[i]
	}
	sort.SliceStable(order, func(a, b int) bool { return remainders[order[a]] > remainders[order[b]] })
	for i := 0; i < left; i++ {
		lost[order[i%checkCount]]++
	}
	return lost
}

// checkResult is one row of health.checks (API 3).
type checkResult struct {
	Check         string   `json:"check"`
	Status        string   `json:"status"`
	PointsLost    int      `json:"pointsLost"`
	Value         float64  `json:"value"`
	WarningLimit  *float64 `json:"warningLimit"`
	CriticalLimit float64  `json:"criticalLimit"`
	Reason        string   `json:"reason"`
}

// rule is a check's limits; undersized files have no warning limit.
type rule struct {
	WarningLimit  *float64 `json:"warningLimit"`
	CriticalLimit float64  `json:"criticalLimit"`
}

type rules struct {
	Fragments       rule `json:"FRAGMENTS"`
	Undersized      rule `json:"UNDERSIZED_FILES"`
	EqualityDeletes rule `json:"EQUALITY_DELETES"`
	PositionDeletes rule `json:"POSITION_DELETES"`
	SnapshotBuildup rule `json:"SNAPSHOT_BUILDUP"`
}

func limit(v float64) *float64 { return &v }

var healthRules = rules{
	Fragments:       rule{WarningLimit: limit(fragmentsWarning), CriticalLimit: fragmentsCritical},
	Undersized:      rule{CriticalLimit: undersizedCritical},
	EqualityDeletes: rule{WarningLimit: limit(equalityWarning), CriticalLimit: equalityCritical},
	PositionDeletes: rule{WarningLimit: limit(positionWarning), CriticalLimit: positionCritical},
	SnapshotBuildup: rule{WarningLimit: limit(buildupWarning), CriticalLimit: buildupCritical},
}

// assessment is a table's health at one set of counts.
type assessment struct {
	score  int
	tier   string
	checks []checkResult // all five, so their pointsLost add up to 100 - score
}

func assess(c *counts, sz sizes) assessment {
	values, extras := c.values(), c.extras(sz.target)
	score := scoreOf(&extras)
	lost := pointsLost(score, &extras)

	fragments := levelOf(values[idxFragments], fragmentsWarning, fragmentsCritical)
	undersized := levelOf(values[idxUndersized], 0, undersizedCritical)
	equality, equalityLimit := c.equalityLevel(values[idxEquality])
	position := levelOf(values[idxPosition], positionWarning, positionCritical)
	buildup := levelOf(values[idxBuildup], buildupWarning, buildupCritical)

	checks := []checkResult{
		{Check: checkFragments, Status: fragments, Reason: fragmentsReason(c, fragments, sz)},
		{Check: checkUndersized, Status: undersized, Reason: undersizedReason(c, undersized, sz)},
		{Check: checkEqualityDeletes, Status: equality, Reason: equalityReason(c, equality, equalityLimit)},
		{Check: checkPositionDeletes, Status: position, Reason: positionReason(c, position)},
		{Check: checkSnapshotBuildup, Status: buildup, Reason: buildupReason(c, buildup)},
	}
	limits := [checkCount]rule{
		healthRules.Fragments, healthRules.Undersized, healthRules.EqualityDeletes,
		healthRules.PositionDeletes, healthRules.SnapshotBuildup,
	}
	critical := false
	for i := range checks {
		checks[i].PointsLost = lost[i]
		checks[i].Value = round4(values[i])
		checks[i].WarningLimit = limits[i].WarningLimit
		checks[i].CriticalLimit = limits[i].CriticalLimit
		critical = critical || checks[i].Status == levelCritical
	}
	return assessment{score: score, tier: tierOf(score, critical), checks: checks}
}

// tierOf applies the table tiers: Healthy needs 80+ and no Critical check.
func tierOf(score int, anyCritical bool) string {
	switch {
	case score < 50:
		return levelCritical
	case score < 80 || anyCritical:
		return levelWarning
	default:
		return tierHealthy
	}
}

// levelOf compares a value with its limits; a warning limit of 0 means the check has none.
func levelOf(value, warning, critical float64) string {
	switch {
	case value >= critical:
		return levelCritical
	case warning > 0 && value >= warning:
		return levelWarning
	default:
		return levelOK
	}
}

// equalityLevel also looks at the number of delete files: each one is applied to every older data
// file, so many files hurt even while few rows are deleted. It returns the limit that was crossed.
func (c *counts) equalityLevel(value float64) (level, crossed string) {
	switch {
	case value >= equalityCritical:
		return levelCritical, percent(equalityCritical) + "%"
	case c.eqDeleteFiles > 0 && float64(c.eqDeleteFiles) >= equalityCriticalFiles*float64(c.dataFiles()):
		return levelCritical, "delete files at " + percent(equalityCriticalFiles) + "% of data files"
	case value >= equalityWarning:
		return levelWarning, percent(equalityWarning) + "%"
	case c.eqDeleteFiles >= equalityWarningFiles:
		return levelWarning, strconv.Itoa(equalityWarningFiles) + " files"
	default:
		return levelOK, ""
	}
}

// reason texts: one template per check and status (contract, "The reason field")

func fragmentsReason(c *counts, level string, sz sizes) string {
	share := percent(ratio(c.fragments, c.dataFiles()))
	if level == levelOK {
		return fmt.Sprintf("%s%% of data files are fragments; under the %s%% warning limit.", share, percent(fragmentsWarning))
	}
	crossed := fragmentsWarning
	if level == levelCritical {
		crossed = fragmentsCritical
	}
	return fmt.Sprintf("%s%% of data files are fragments (%d of %d files at %s or less); %s limit is %s%%. Each one is a file every query has to open. Lite runs merge them.",
		share, c.fragments, c.dataFiles(), megabytes(sz.fragment), strings.ToLower(level), percent(crossed))
}

func undersizedReason(c *counts, level string, sz sizes) string {
	share := percent(ratio(c.undersized, c.dataFiles()))
	if level == levelOK {
		return fmt.Sprintf("%s%% of data files are undersized; under the %s%% critical limit.", share, percent(undersizedCritical))
	}
	return fmt.Sprintf("%s%% of data files are undersized and can be merged (%d files of %s–%s); critical limit is %s%%. Queries open more files than needed. Medium runs rewrite them.",
		share, c.undersized, megabytes(sz.fragment), megabytes(sz.minTarget), percent(undersizedCritical))
}

func equalityReason(c *counts, level, crossed string) string {
	share := percent(ratio(c.eqDeleteRows, c.records))
	if level == levelOK {
		return fmt.Sprintf("Equality deletes are %s%% of rows (%d files); under the %s%% warning limit.", share, c.eqDeleteFiles, percent(equalityWarning))
	}
	return fmt.Sprintf("Equality deletes are %s%% of rows (%d files); %s limit is %s. Every query has to match rows against the deleted keys. Full runs fold them into data files.",
		share, c.eqDeleteFiles, strings.ToLower(level), crossed)
}

func positionReason(c *counts, level string) string {
	share := percent(ratio(c.posDeleteRows, c.records))
	if level == levelOK {
		return fmt.Sprintf("Position deletes are %s%% of rows (%d files); under the %s%% warning limit.", share, c.posDeleteFiles, percent(positionWarning))
	}
	crossed := positionWarning
	if level == levelCritical {
		crossed = positionCritical
	}
	return fmt.Sprintf("Position deletes are %s%% of rows (%d files); %s limit is %s%%. Queries skip these rows by position. Medium and Full runs apply them.",
		share, c.posDeleteFiles, strings.ToLower(level), percent(crossed))
}

func buildupReason(c *counts, level string) string {
	if level == levelOK {
		return fmt.Sprintf("%s snapshots are older than the keep time; under the %s warning limit.", thousands(c.expirable), thousands(buildupWarning))
	}
	crossed := int64(buildupWarning)
	if level == levelCritical {
		crossed = buildupCritical
	}
	return fmt.Sprintf("%s snapshots are older than the keep time; %s limit is %s. Every query loads them with the table metadata. Snapshot expiry removes them.",
		thousands(c.expirable), strings.ToLower(level), thousands(crossed))
}

// thousands renders a count with a comma every three digits: 1,000.
func thousands(n int64) string {
	digits := strconv.FormatInt(n, 10)
	for i := len(digits) - 3; i > 0; i -= 3 {
		digits = digits[:i] + "," + digits[i:]
	}
	return digits
}

// percent renders a 0-1 ratio as a percentage number: whole from 10 up, one decimal below so small
// delete shares do not all read as 0.
func percent(value float64) string {
	p := value * 100
	if p >= 10 {
		return strconv.FormatFloat(p, 'f', 0, 64)
	}
	return strings.TrimSuffix(strconv.FormatFloat(p, 'f', 1, 64), ".0")
}

func megabytes(size int64) string {
	return strconv.FormatInt(size>>20, 10) + " MB"
}

func round4(v float64) float64 {
	return math.Round(v*1e4) / 1e4
}
