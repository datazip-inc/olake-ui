package etl

import (
	"fmt"
	"net/http"

	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
	"github.com/gin-gonic/gin"
)

// @Summary Preview an issue report
// @Tags Reports
// @Description Return the issue report exactly as it would be sent to OLake, with credentials masked.
// @Param   projectid     path    string  true    "project id (default is 123)"
// @Param   body          body    dto.ReportRequest true "report data"
// @Success 200 {object} dto.JSONResponse{data=dto.Report}
// @Failure 400 {object} dto.Error400Response "failed to validate request"
// @Failure 401 {object} dto.Error401Response "unauthorized"
// @Failure 413 {object} dto.Error413Response "payload too large"
// @Router /api/v1/project/{projectid}/reports/preview [post]
func (h *Handler) PreviewReport(c *gin.Context) {
	report, ok := h.buildReport(c)
	if !ok {
		return
	}
	utils.SuccessResponse(c, "report preview built successfully", report)
}

// @Summary Send an issue report
// @Tags Reports
// @Description Mask credentials in the issue report and send it to the OLake maintainers.
// @Param   projectid     path    string  true    "project id (default is 123)"
// @Param   body          body    dto.ReportRequest true "report data"
// @Success 200 {object} dto.JSONResponse{data=dto.ReportSentResponse}
// @Failure 400 {object} dto.Error400Response "failed to validate request"
// @Failure 401 {object} dto.Error401Response "unauthorized"
// @Failure 413 {object} dto.Error413Response "payload too large"
// @Failure 502 {object} dto.Error502Response "failed to send report"
// @Router /api/v1/project/{projectid}/reports [post]
func (h *Handler) SendReport(c *gin.Context) {
	report, ok := h.buildReport(c)
	if !ok {
		return
	}

	id, err := h.etl.SendReport(c.Request.Context(), report)
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadGateway, fmt.Sprintf("failed to send report: %s", err), err)
		return
	}

	logger.Infof("Report sent report_id[%s] kind[%s] connector_type[%s]", id, report.Kind, report.ConnectorType)
	utils.SuccessResponse(c, "report sent successfully", dto.ReportSentResponse{ID: id})
}

// buildReport validates the request and builds the masked report. It writes the error response
// and returns false when the request is invalid.
func (h *Handler) buildReport(c *gin.Context) (*dto.Report, bool) {
	if _, err := utils.GetProjectID(c); err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, fmt.Sprintf("failed to validate request: %s", err), err)
		return nil, false
	}

	var req dto.ReportRequest
	if err := utils.BindAndValidate(c, &req); err != nil {
		utils.ErrorResponse(c, utils.StatusFromBindError(err), fmt.Sprintf("failed to validate request: %s", err), err)
		return nil, false
	}

	report, err := h.etl.BuildReport(c.Request.Context(), &req)
	if err != nil {
		utils.ErrorResponse(c, http.StatusBadRequest, fmt.Sprintf("failed to validate request: %s", err), err)
		return nil, false
	}
	return report, true
}
