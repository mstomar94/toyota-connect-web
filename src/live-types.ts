/** Compatibility surface retained while domain models and Toyota DTOs have separate ownership. */
export { numberField, record, textField } from "./domain/value";
export type { LiveVehicle } from "./domain/vehicle";
export type {
  AuthChallenge,
  AuthInput,
  LiveSession,
  OperationInfo,
} from "./services/toyota/contracts";
export { payload, responseRows } from "./services/toyota/response";
export { parseVehicles } from "./services/toyota/vehicle-adapter";
export type { Page, PortalProps, ResourceState } from "./shared/types";
