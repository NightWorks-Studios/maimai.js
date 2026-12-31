export class MaimaiJsError extends Error {
  status?: number;
  code?: number;

  constructor(message?: string, status?: number, code?: number) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class InvalidJsonError extends MaimaiJsError {}

export class InvalidPlayerIdentifierError extends MaimaiJsError {}

export class InvalidTokenError extends MaimaiJsError {}

export class InvalidDeveloperTokenError extends InvalidTokenError {}

export class InvalidPlateError extends MaimaiJsError {}

export class PrivacyLimitationError extends MaimaiJsError {}

export class RateLimitError extends MaimaiJsError {}

export class DeprecatedEndpointError extends MaimaiJsError {}

export class InvalidWechatTokenError extends MaimaiJsError {}

export class WechatTokenExpiredError extends InvalidWechatTokenError {}

export class ArcadeError extends MaimaiJsError {}
export class AimeServerError extends MaimaiJsError {}
export class ArcadeIdentifierError extends MaimaiJsError {}
export class TitleServerBlockedError extends MaimaiJsError {}
export class TitleServerNetworkError extends MaimaiJsError {}
