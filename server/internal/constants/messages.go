package constants

import "errors"

// Common error messages
var (
	// User related errors
	ErrUserNotFound       = errors.New("user not found")
	ErrInvalidCredentials = errors.New("invalid credentials")
	ErrUserAlreadyExists  = errors.New("user already exists")
	ErrPasswordProcessing = errors.New("failed to process password")

	// Source related errors
	ErrSourceNotFound      = errors.New("source not found")
	ErrDestinationNotFound = errors.New("destination not found")
	ErrJobNotFound         = errors.New("job not found")
	ErrConfigDecrypt       = errors.New("failed to decrypt config")

	ErrPreserveToastValuesLocked = errors.New("preserve_toast_values can only be set when the source is created")

	// ErrStreamsFormat rejects a catalog whose format does not fit the job or its driver
	ErrStreamsFormat = errors.New("invalid streams format")
	// ErrClearDestinationRunning rejects a job update while the job's clear-destination runs
	ErrClearDestinationRunning = errors.New("clear-destination is in progress, cannot update job")
	// ErrSyncStarting refuses a sync while an agent sync holds the job's schedule
	ErrSyncStarting = errors.New("a sync is starting, try again")
	// ErrSyncRunning refuses an agent sync while a run of the job is going
	ErrSyncRunning = errors.New("a sync is already running")
	// ErrSchedulePaused refuses an agent sync while the job's schedule is paused for another reason
	ErrSchedulePaused = errors.New("the job's schedule is paused, try again later")

	// Issue report errors
	ErrInvalidReport     = errors.New("invalid report")
	ErrReportRunNotFound = errors.New("run not found")
	// ErrReportTooLarge rejects a run whose files are over reportMaxBytes in services/etl/report_files.go.
	ErrReportTooLarge = errors.New("the run's files are larger than the 30 MB a report can hold")

	// Log related errors
	ErrInvalidLogCursor   = errors.New("invalid log cursor")
	ErrSyncFolderNotFound = errors.New("no sync folder found")
)

// Validation messages
const (
	ValidationInvalidRequestFormat = "Invalid request format"
)
