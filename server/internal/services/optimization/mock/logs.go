package mock

import (
	"archive/tar"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const (
	logInfo  = "INFO"
	logError = "ERROR"

	driverLogger = "org.apache.amoro.optimizer.spark.SparkOptimizer"
	taskLogger   = "org.apache.amoro.optimizer.common.OptimizerExecutor"
	expiryLogger = "org.apache.amoro.server.scheduler.inline.SnapshotsExpiringExecutor"

	maxTaskLogs = 4
)

// processLogs is GET /logs/process/{processId}.
type processLogs struct {
	ProcessID string     `json:"processId"`
	Exists    bool       `json:"exists"`
	Message   string     `json:"message,omitempty"`
	DriverLog *logFile   `json:"driverLog"`
	TaskLogs  []*logFile `json:"taskLogs"`
}

type logFile struct {
	TaskID  string     `json:"taskId,omitempty"`
	Exists  bool       `json:"exists"`
	Content []logEntry `json:"content"`
}

type logEntry struct {
	Level      string `json:"level"`
	Time       string `json:"time"`
	ProcessID  string `json:"processId"`
	TaskID     string `json:"taskId"`
	Logger     string `json:"logger"`
	Message    string `json:"message"`
	StackTrace string `json:"stackTrace,omitempty"`
}

// logWriter spreads a file's lines evenly over the run's duration.
type logWriter struct {
	r      *run
	taskID string
	logger string
	step   time.Duration
	file   *logFile
}

func newLogWriter(r *run, taskID, logger string, lines int) *logWriter {
	return &logWriter{
		r: r, taskID: taskID, logger: logger,
		step: r.finish.Sub(r.start) / time.Duration(lines),
		file: &logFile{TaskID: taskID, Exists: true},
	}
}

func (lw *logWriter) add(level, trace, format string, args ...any) {
	at := lw.r.start.Add(lw.step * time.Duration(len(lw.file.Content)))
	lw.file.Content = append(lw.file.Content, logEntry{
		Level: level, Time: at.UTC().Format("2006-01-02T15:04:05.000Z"), ProcessID: lw.r.id, TaskID: lw.taskID,
		Logger: lw.logger, Message: fmt.Sprintf(format, args...), StackTrace: trace,
	})
}

func stackTrace(reason string) string {
	return reason + `
	at org.apache.amoro.optimizer.common.OptimizerExecutor.executeTask(OptimizerExecutor.java:156)
	at org.apache.amoro.optimizer.spark.SparkOptimizingTaskFunction.call(SparkOptimizingTaskFunction.java:52)
	at org.apache.spark.api.java.JavaPairRDD$.$anonfun$toScalaFunction$1(JavaPairRDD.scala:1070)
	at org.apache.spark.scheduler.ResultTask.runTask(ResultTask.scala:93)
	at org.apache.spark.executor.Executor$TaskRunner.run(Executor.scala:620)
	at java.base/java.lang.Thread.run(Thread.java:840)`
}

// logsOf writes the log files a run would have left: the driver (or cleanup) log and up to four
// task logs. A failed run carries ERROR entries with a stack trace.
func (t *table) logsOf(r *run) (driver *logFile, tasks []*logFile) {
	failed := r.status == statusFailed
	if r.kind == kindExpiry {
		lw := newLogWriter(r, "", expiryLogger, 4)
		lw.add(logInfo, "", "Start expiring snapshots of table %s", t.fullName())
		lw.add(logInfo, "", "Snapshots before expiry: %s, keep duration %s, keep at least %s", r.summary["snapshotsBefore"], t.props["snapshot.keep.duration"], t.props["snapshot.keep.min-count"])
		lw.add(logInfo, "", "Expired %s snapshots, retained %s", r.summary["snapshotsExpired"], r.summary["snapshotsRetained"])
		lw.add(logInfo, "", "Finished expiring snapshots of table %s in %s", t.fullName(), r.finish.Sub(r.start))
		return lw.file, []*logFile{}
	}

	taskCount := min(r.tasks, maxTaskLogs)
	lw := newLogWriter(r, "", driverLogger, taskCount+8)
	lw.add(logInfo, "", "Starting %s optimizing process %s for table %s", r.kind, r.id, t.fullName())
	lw.add(logInfo, "", "Planned %d tasks over %d input files (%s)", r.tasks, r.input.FileCnt, formatBytes(r.input.TotalSize))
	lw.add(logInfo, "", "Submitted Spark application spark-%s to optimizer group %s", r.id, optimizerGroup)
	lw.add(logInfo, "", "Acquired %d executor threads, polling tasks", taskCount)
	for task := 1; task <= taskCount; task++ {
		taskID := strconv.Itoa(task)
		tw := newLogWriter(r, taskID, taskLogger, 4)
		tw.add(logInfo, "", "Polled task %s of process %s", taskID, r.id)
		tw.add(logInfo, "", "Reading input files of table %s", t.fullName())
		if failed && task == taskCount {
			tw.add(logError, stackTrace(r.failReason), "Task %s failed: %s", taskID, r.failReason)
			lw.add(logError, stackTrace(r.failReason), "Task %s failed: %s", taskID, r.failReason)
		} else {
			tw.add(logInfo, "", "Rewrote input files into target-size files")
			tw.add(logInfo, "", "Task %s completed", taskID)
			lw.add(logInfo, "", "Task %s completed", taskID)
		}
		tasks = append(tasks, tw.file)
	}
	if failed {
		lw.add(logError, stackTrace(r.failReason), "Optimizing process %s failed: %s", r.id, r.failReason)
		lw.add(logInfo, "", "Released optimizer resources, table %s left unchanged", t.fullName())
		return lw.file, tasks
	}
	lw.add(logInfo, "", "All %d tasks succeeded, committing", r.tasks)
	lw.add(logInfo, "", "Committing %d output files, replacing %d input files", r.output.FileCnt, r.input.FileCnt)
	lw.add(logInfo, "", "Committed snapshot %s to table %s", r.after.SnapshotID, t.fullName())
	lw.add(logInfo, "", "Optimizing process %s finished in %s", r.id, r.finish.Sub(r.start))
	return lw.file, tasks
}

// processRun resolves {processId} to a run that left logs; a skipped firing never started.
func (f *fusion) processRun(r *http.Request) (*table, *run) {
	t, proc := f.run(r.PathValue("processId"))
	if proc == nil || proc.status == statusSkipped {
		return nil, nil
	}
	return t, proc
}

// GET /logs/process/{processId}
func (f *fusion) getProcessLogs(w http.ResponseWriter, r *http.Request) {
	t, proc := f.processRun(r)
	if proc == nil {
		ok(w, processLogs{ProcessID: r.PathValue("processId"), Message: "Process log directory not found", TaskLogs: []*logFile{}})
		return
	}
	driver, tasks := t.logsOf(proc)
	ok(w, processLogs{ProcessID: proc.id, Exists: true, DriverLog: driver, TaskLogs: tasks})
}

// ndjson renders a log file the way Fusion stores it: one JSON entry per line.
func (file *logFile) ndjson() []byte {
	var out strings.Builder
	for i := range file.Content {
		line, _ := json.Marshal(&file.Content[i])
		out.Write(line)
		out.WriteByte('\n')
	}
	return []byte(out.String())
}

// GET /logs/process/{processId}/file/{file}: one log file as a download, "driver" or a task id.
func (f *fusion) downloadLogFile(w http.ResponseWriter, r *http.Request) {
	t, proc := f.processRun(r)
	if proc == nil {
		fail(w, codeNotFound, "log file not found: %s/%s.log", r.PathValue("processId"), r.PathValue("file"))
		return
	}
	driver, tasks := t.logsOf(proc)
	file := driver
	for _, task := range tasks {
		if task.TaskID == r.PathValue("file") {
			file = task
		}
	}
	w.Header().Set("Content-Type", "text/plain; charset=UTF-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.log"`, r.PathValue("file")))
	_, _ = w.Write(file.ndjson())
}

// GET /logs/process/{processId}/download: every log file of the run in one tar archive.
func (f *fusion) downloadLogs(w http.ResponseWriter, r *http.Request) {
	t, proc := f.processRun(r)
	if proc == nil {
		fail(w, codeNotFound, "process log directory not found: %s", r.PathValue("processId"))
		return
	}
	driver, tasks := t.logsOf(proc)
	driver.TaskID = "driver"

	w.Header().Set("Content-Type", "application/x-tar")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="compaction-logs-%s.tar"`, proc.id))
	archive := tar.NewWriter(w)
	for _, file := range append([]*logFile{driver}, tasks...) {
		content := file.ndjson()
		// the recorder behind w cannot fail, so the archive errors are not checked
		_ = archive.WriteHeader(&tar.Header{Name: file.TaskID + ".log", Mode: 0o644, Size: int64(len(content)), ModTime: proc.finish})
		_, _ = archive.Write(content)
	}
	_ = archive.Close()
}
