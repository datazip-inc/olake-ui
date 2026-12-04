package mock

import "net/http"

// routes registers every Fusion endpoint the mock answers, under /api/ams/v1. The apiKey and
// signature query parameters the client adds are ignored: there is no auth to check.
func (f *fusion) routes() *http.ServeMux {
	const (
		api          = "/api/ams/v1"
		tablePath    = api + "/tables/catalogs/{catalog}/dbs/{db}/tables/{table}"
		catalogPath  = api + "/catalogs/{catalog}"
		logsPath     = api + "/logs/process/{processId}"
		terminalPath = api + "/terminal"
	)
	mux := http.NewServeMux()

	// health / observability contract
	mux.HandleFunc("GET "+api+"/overview/summary", f.read(f.getOverviewSummary))
	mux.HandleFunc("GET "+api+"/tables", f.read(f.listTables))
	mux.HandleFunc("GET "+tablePath+"/details", f.read(f.onTable(f.getTableDetails)))
	mux.HandleFunc("GET "+tablePath+"/health-history", f.read(f.onTable(f.getHealthHistory)))
	mux.HandleFunc("POST "+tablePath+"/health/refresh", f.write(f.onTable(f.refreshHealth)))
	mux.HandleFunc("GET "+tablePath+"/optimizing-processes", f.read(f.onTable(f.listProcesses)))
	mux.HandleFunc("GET "+tablePath+"/partitions/{partition}/files", f.read(f.onTable(f.listFiles)))
	mux.HandleFunc("GET "+tablePath+"/snapshots", f.read(f.onTable(f.listSnapshots)))

	// what the BFF and the UI already call today
	mux.HandleFunc("POST "+tablePath+"/optimizing-processes/{processId}/cancel", f.write(f.onTable(f.cancelProcess)))
	mux.HandleFunc("GET "+api+"/catalogs", f.read(f.listCatalogs))
	mux.HandleFunc("POST "+api+"/catalogs", f.write(f.createCatalog))
	mux.HandleFunc("GET "+catalogPath, f.read(f.onCatalog(f.getCatalog)))
	mux.HandleFunc("PUT "+catalogPath, f.write(f.onCatalog(f.updateCatalog)))
	mux.HandleFunc("DELETE "+catalogPath, f.write(f.onCatalog(f.deleteCatalog)))
	mux.HandleFunc("GET "+catalogPath+"/databases", f.read(f.onCatalog(f.listDatabases)))
	mux.HandleFunc("GET "+catalogPath+"/databases/{db}/tables", f.read(f.onCatalog(f.listDatabaseTables)))
	mux.HandleFunc("POST "+terminalPath+"/catalogs/{catalog}/execute", f.write(f.onCatalog(f.executeSQL)))
	mux.HandleFunc("GET "+terminalPath+"/{sessionId}/logs", f.read(f.getSessionLogs))
	mux.HandleFunc("GET "+logsPath, f.read(f.getProcessLogs))
	mux.HandleFunc("GET "+logsPath+"/file/{file}", f.read(f.downloadLogFile))
	mux.HandleFunc("GET "+logsPath+"/download", f.read(f.downloadLogs))
	// the install id is accepted and dropped: the mock reports no telemetry
	mux.HandleFunc("PUT "+api+"/telemetry/install-id", func(w http.ResponseWriter, _ *http.Request) { ok(w, nil) })

	mux.HandleFunc("/", notFound)
	return mux
}
