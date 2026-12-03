package telemetry

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/database"
	"github.com/datazip-inc/olake-ui/server/internal/storage"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
)

var (
	instance   *Telemetry
	userIDOnce sync.Once
	userID     string
)

type LocationInfo struct {
	Country string `json:"country"`
	Region  string `json:"region"`
	City    string `json:"city"`
}

type PlatformInfo struct {
	OS        string
	Arch      string
	DeviceCPU string
}

type Telemetry struct {
	OlakeUIVersion string
	httpClient     *http.Client
	platform       PlatformInfo
	ipAddress      string
	locationInfo   *LocationInfo
	TempUserID     string
	username       string
	db             *database.Database
}

// Disabled reports whether telemetry is switched off for this process.
func Disabled() bool {
	disabled, _ := strconv.ParseBool(os.Getenv("TELEMETRY_DISABLED"))
	return disabled
}

// EnsureUserID resolves the anonymous OLake install id, generating and persisting one on first
// run. The OLake UI owns this id: every other OLake product, Fusion included, reports telemetry
// under the value returned here. It is safe to call from anywhere and resolves only once.
func EnsureUserID(ctx context.Context) string {
	if Disabled() {
		return ""
	}

	userIDOnce.Do(func() {
		configDir := filepath.Join(os.TempDir(), "olake-config", "telemetry")
		idPath := filepath.Join(configDir, TelemetryUserIDFile)
		relativePath := path.Join("telemetry", TelemetryUserIDFile)
		newID := func() string {
			hash := sha256.New()
			hash.Write([]byte(time.Now().String()))
			return hex.EncodeToString(hash.Sum(nil))[:32]
		}

		switch storage.Mode() {
		case constants.StorageModeS3:
			if idBytes, _, err := storage.ReadFileFromS3(ctx, "", relativePath, false); err == nil {
				userID = string(idBytes)
				return
			}

			id := newID()
			_ = storage.WriteFilesToS3(ctx, constants.DefaultConfigDir, []storage.JobConfig{{RelativePath: relativePath, Data: id}})
			userID = id
		default:
			if idBytes, err := os.ReadFile(idPath); err == nil {
				userID = string(idBytes)
				return
			}

			id := newID()
			if err := os.MkdirAll(configDir, 0755); err != nil {
				userID = id
			}
			_ = os.WriteFile(idPath, []byte(id), 0600)
			userID = id
		}
	})

	return userID
}

func InitTelemetry(ctx context.Context, db *database.Database) {
	go func() {
		if Disabled() {
			return
		}

		ip := getOutboundIP()

		// Generate user ID during initialization
		tempUserID := EnsureUserID(ctx)
		if tempUserID == "" {
			logger.Debug("no user id found skipping telemetry")
			return
		}

		logger.Infof("telemetry initialized with user ID: %s, and App version: %s", tempUserID, constants.AppVersion)

		instance = &Telemetry{
			httpClient: &http.Client{Timeout: TelemetryConfigTimeout},
			platform: PlatformInfo{
				OS:        runtime.GOOS,
				Arch:      runtime.GOARCH,
				DeviceCPU: fmt.Sprintf("%d cores", runtime.NumCPU()),
			},
			OlakeUIVersion: constants.AppVersion,
			ipAddress:      ip,
			TempUserID:     tempUserID,
			locationInfo:   getLocationFromIP(ip),
			db:             db,
		}
	}()
}

func getOutboundIP() string {
	resp, err := http.Get(IPUrl)
	if err != nil {
		return IPNotFound
	}
	defer resp.Body.Close()

	ipBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return IPNotFound
	}

	return string(ipBody)
}

func getLocationFromIP(ip string) *LocationInfo {
	locationInfo := &LocationInfo{
		Country: "NA",
		Region:  "NA",
		City:    "NA",
	}

	if ip == IPNotFound || ip == "" {
		return locationInfo
	}
	// TODO: remove context.Background() from everywhere creare a context in main.go
	ctx, cancel := context.WithTimeout(context.Background(), TelemetryConfigTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, "GET", fmt.Sprintf("https://ipinfo.io/%s/json", ip), http.NoBody)
	if err != nil {
		return locationInfo
	}

	client := http.Client{Timeout: TelemetryConfigTimeout}
	resp, err := client.Do(req)
	if err != nil {
		return locationInfo
	}
	defer resp.Body.Close()

	var info struct {
		Country string `json:"country"`
		Region  string `json:"region"`
		City    string `json:"city"`
	}

	if err := json.NewDecoder(resp.Body).Decode(&info); err != nil {
		return locationInfo
	}

	return &LocationInfo{
		Country: info.Country,
		Region:  info.Region,
		City:    info.City,
	}
}

// TrackEvent sends a custom event to Segment
func TrackEvent(ctx context.Context, eventName string, properties map[string]interface{}) error {
	if instance.httpClient == nil {
		return fmt.Errorf("telemetry client is nil")
	}

	if properties == nil {
		properties = make(map[string]interface{})
	}
	// Add username to properties if available
	if instance.username != "" {
		properties["username"] = instance.username
	}
	// sync events carry the job's flag from the worker; keep it over the request's
	if _, ok := properties["is_ai_agent"]; !ok {
		properties["is_ai_agent"] = IsAIAgent(ctx)
	}
	props := map[string]interface{}{
		"os":                  instance.platform.OS,
		"arch":                instance.platform.Arch,
		"device_cpu":          instance.platform.DeviceCPU,
		"ip_address":          instance.ipAddress,
		"location":            instance.locationInfo,
		"distinct_id":         instance.TempUserID,
		"time":                time.Now().Unix(),
		"event_original_name": eventName,
		"olake_ui_version":    instance.OlakeUIVersion,
	}
	for key, value := range props {
		properties[key] = value
	}

	body := map[string]interface{}{
		"event":      eventName,
		"properties": properties,
	}

	propsBody, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(context.Background(), "POST", ProxyTrackURL, strings.NewReader(string(propsBody)))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := instance.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		respBody, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("failed to send telemetry event, status: %s, response: %s", resp.Status, string(respBody))
	}
	return nil
}

// SetUsername sets the username for telemetry tracking
func SetUsername(username string) {
	if instance != nil {
		instance.username = username
	}
}

func GetTelemetryUserID(ctx context.Context) string {
	return EnsureUserID(ctx)
}

func GetVersion() string {
	if instance != nil {
		return instance.OlakeUIVersion
	}
	return ""
}
