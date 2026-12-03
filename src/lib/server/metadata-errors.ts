export class MetadataImportError extends Error {
  constructor(public readonly code: "invalid_json" | "invalid_format" | "unavailable", message: string, public readonly fileName = "") {
    super(message);
    this.name = "MetadataImportError";
  }
}

export class MetadataImportConflictError extends Error {
  constructor() {
    super("Metadata import changed after preview.");
    this.name = "MetadataImportConflictError";
  }
}
