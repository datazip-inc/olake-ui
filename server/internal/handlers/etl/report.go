package etl

import (
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
	"github.com/gin-gonic/gin"
)

// @Summary Send an issue report
// @Tags Reports
// @Description Report a failed check, discover or sync run to the OLake maintainers. The server reads the run's error, configs and logs, masks credentials, and sends report.json with the run's files as plain text files. A connector log too large to send whole is sent as its head, a few windows from the middle and its tail. It answers once the report is delivered.
// @Param   projectid     path    string  true    "project id (default is 123)"
// @Param   body          body    dto.ReportRequest true "report data"
// @Success 200 {object} dto.JSONResponse{data=dto.ReportResponse}
// @Failure 400 {object} dto.Error400Response "failed to validate request"
// @Failure 401 {object} dto.Error401Response "unauthorized"
// @Failure 404 {object} dto.Error404Response "run not found"
// @Failure 413 {object} dto.Error413Response "payload too large"
// @Failure 502 {object} dto.Error502Response "failed to send report"
// @Router /api/v1/project/{projectid}/reports [post]
func (h *Handler) SendReport(c *gin.Context) {
	projectID, err := utils.GetProjectID(c)
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, fmt.Sprintf("failed to validate request: %s", err), err)
		return
	}

	var req dto.ReportRequest
	if err := utils.BindAndValidate(c, &req); err != nil {
		utils.ErrorResponse(c, utils.StatusFromBindError(err), fmt.Sprintf("failed to validate request: %s", err), err)
		return
	}

	// Reading and sending the run's logs can outlast the server's write timeout.
	if err := http.NewResponseController(c.Writer).SetWriteDeadline(time.Now().Add(constants.ReportSendTimeout + time.Minute)); err != nil {
		logger.Warnf("report: failed to extend the write deadline: %s", err)
	}

	reportID, err := h.etl.SendReport(c.Request.Context(), projectID, &req)
	switch {
	case errors.Is(err, constants.ErrInvalidReport):
		utils.ErrorResponse(c, http.StatusBadRequest, fmt.Sprintf("failed to validate request: %s", err), err)
		return
	case errors.Is(err, constants.ErrReportRunNotFound):
		utils.ErrorResponse(c, http.StatusNotFound, fmt.Sprintf("failed to find the run: %s", err), err)
		return
	case errors.Is(err, constants.ErrReportTooLarge):
		utils.ErrorResponse(c, http.StatusRequestEntityTooLarge, fmt.Sprintf("failed to send report: %s", err), err)
		return
	case err != nil:
		utils.ErrorResponse(c, http.StatusBadGateway, fmt.Sprintf("failed to send report: %s", err), err)
		return
	}

	utils.SuccessResponse(c, "report sent successfully", dto.ReportResponse{ReportID: reportID})
}
