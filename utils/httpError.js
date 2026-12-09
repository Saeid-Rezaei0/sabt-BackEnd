class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   * @param {object} [details] جزئیات اضافه (مثلاً فهرست ملاحظات رعایت‌نشده)
   */
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const badRequest = (msg, details) => new HttpError(400, msg, details);
const forbidden = (msg = "دسترسی غیرمجاز") => new HttpError(403, msg);
const notFound = (msg = "یافت نشد") => new HttpError(404, msg);
const conflict = (msg, details) => new HttpError(409, msg, details);

module.exports = { HttpError, badRequest, forbidden, notFound, conflict };
