package dto

// ReportKindDestinationTestConnection is a report sent from a failed destination test connection.
const ReportKindDestinationTestConnection = "destination_test_connection"

// ReportRequest is an issue report the user chose to send from a failure in the UI. The server
// masks credentials and adds install details before it leaves the OLake server.
type ReportRequest struct {
	Kind             string           `json:"kind" binding:"required,oneof=destination_test_connection" example:"destination_test_connection"`
	ConnectorType    string           `json:"connector_type" binding:"required" example:"iceberg"`
	ConnectorVersion string           `json:"connector_version" binding:"required" example:"v0.2.7"`
	Config           JSONConfig       `json:"config" binding:"required" example:"{\"writer\":{\"catalog_type\":\"glue\"}}"`
	ErrorMessage     string           `json:"error_message" example:"failed to load catalog: AccessDenied"`
	Logs             []ReportLogEntry `json:"logs"`
	// Flow is the page the failure happened on: creating or editing a destination, or creating a job.
	Flow string `json:"flow" binding:"required,oneof=create edit job_create" example:"create"`
	// SourceType is the job's source when the destination is tested during job creation. The
	// destination test runs inside that source's driver image.
	SourceType string `json:"source_type,omitempty" example:"postgres"`
	// Attempt counts the failed test connections on this page, including this one.
	Attempt int    `json:"attempt" binding:"min=0" example:"3"`
	Note    string `json:"note,omitempty" binding:"max=2000" example:"Trying to connect to Glue in another account"`
	Contact string `json:"contact,omitempty" binding:"max=200" example:"jane@example.com"`
}

type ReportLogEntry struct {
	Level   string `json:"level" example:"error"`
	Time    string `json:"time" example:"2026-11-27T10:00:00Z"`
	Message string `json:"message"`
}

// Report is exactly what is sent to OLake. The preview endpoint returns it without an ID and a
// creation time, which are assigned on send.
type Report struct {
	ID        string `json:"id,omitempty" example:"rpt_76cb9aeb02f8"`
	CreatedAt string `json:"created_at,omitempty" example:"2026-11-27T10:00:00Z"`
	Kind      string `json:"kind" example:"destination_test_connection"`

	// Install details.
	InstallID      string `json:"install_id,omitempty"`
	OLakeUIVersion string `json:"olake_ui_version"`
	Deployment     string `json:"deployment" example:"docker"`
	StorageMode    string `json:"storage_mode" example:"nfs"`
	OS             string `json:"os" example:"linux"`
	Arch           string `json:"arch" example:"amd64"`

	// What failed and where.
	ConnectorType    string `json:"connector_type" example:"iceberg"`
	ConnectorVersion string `json:"connector_version" example:"v0.2.7"`
	CatalogType      string `json:"catalog_type,omitempty" example:"glue"`
	Flow             string `json:"flow" example:"create"`
	// TestDriver is the source driver whose image ran the test, tagged with ConnectorVersion: the
	// job's source during job creation, otherwise the default driver the server picks.
	TestDriver string `json:"test_driver,omitempty" example:"postgres"`
	Attempt    int    `json:"attempt" example:"3"`

	// Evidence, with credentials masked.
	ErrorMessage string           `json:"error_message"`
	Logs         []ReportLogEntry `json:"logs"`
	Config       any              `json:"config" swaggertype:"object"`

	// Written by the user.
	Note    string `json:"note,omitempty"`
	Contact string `json:"contact,omitempty"`
}

type ReportSentResponse struct {
	ID string `json:"id" example:"rpt_76cb9aeb02f8"`
}
