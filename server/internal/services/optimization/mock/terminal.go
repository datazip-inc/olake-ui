package mock

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
)

const (
	sessionFinished = "Finished"
	sessionFailed   = "Failed"
)

// session is one terminal execution; the BFF polls its logs until it leaves "Running".
type session struct {
	LogStatus string   `json:"logStatus"`
	Logs      []string `json:"logs"`
}

type sessionStarted struct {
	SessionID string `json:"sessionId"`
}

// the statements the BFF sends: ALTER TABLE db.table SET TBLPROPERTIES ('k'='v', ...);
var (
	alterStatement = regexp.MustCompile("(?is)ALTER\\s+TABLE\\s+`?([^\\s.`]+)`?\\.`?([^\\s.`]+)`?\\s+SET\\s+TBLPROPERTIES\\s*\\((.*?)\\)\\s*(?:;|$)")
	propertyPair   = regexp.MustCompile(`'([^']*)'\s*=\s*'([^']*)'`)
)

// POST /terminal/catalogs/{catalog}/execute: applies every ALTER TABLE ... SET TBLPROPERTIES of
// the script to the in-memory tables, so the next read shows the new settings.
func (f *fusion) executeSQL(w http.ResponseWriter, r *http.Request, c *catalog) {
	var body struct {
		SQL string `json:"sql"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		fail(w, codeBadRequest, "invalid terminal request")
		return
	}

	sess := &session{LogStatus: sessionFinished, Logs: []string{}}
	statements := alterStatement.FindAllStringSubmatch(body.SQL, -1)
	if len(statements) == 0 {
		sess.LogStatus = sessionFailed
		sess.Logs = append(sess.Logs, "mock fusion: only ALTER TABLE ... SET TBLPROPERTIES statements are supported")
	}
	for _, statement := range statements {
		db, name := statement[1], statement[2]
		sess.Logs = append(sess.Logs, fmt.Sprintf("prepare execute statement, line:1 : %s", strings.TrimSpace(statement[0])))
		t := f.table(c.Name, db, name)
		if t == nil {
			sess.LogStatus = sessionFailed
			sess.Logs = append(sess.Logs, fmt.Sprintf("org.apache.iceberg.exceptions.NoSuchTableException: Table does not exist: %s.%s", db, name))
			continue
		}
		for _, pair := range propertyPair.FindAllStringSubmatch(statement[3], -1) {
			t.props[pair[1]] = pair[2]
		}
		sess.Logs = append(sess.Logs, "meta : ok")
	}

	sessionID := fmt.Sprintf("mock-session-%d", len(f.sessions)+1)
	f.sessions[sessionID] = sess
	ok(w, sessionStarted{SessionID: sessionID})
}

// GET /terminal/{sessionId}/logs
func (f *fusion) getSessionLogs(w http.ResponseWriter, r *http.Request) {
	sess, found := f.sessions[r.PathValue("sessionId")]
	if !found {
		fail(w, codeNotFound, "terminal session %s not found", r.PathValue("sessionId"))
		return
	}
	ok(w, sess)
}
