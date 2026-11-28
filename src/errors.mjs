// A failure of the bench itself, never a result of the model.
// `fatal` stops the whole experiment without retrying.
export class BenchBreakdown extends Error {
  constructor(message, { fatal = false } = {}) {
    super(message);
    this.name = 'BenchBreakdown';
    this.fatal = fatal;
  }
}

export class Interrupted extends Error {
  constructor(message) {
    super(message);
    this.name = 'Interrupted';
  }
}

export class ExperimentError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ExperimentError';
  }
}

export class ArmError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ArmError';
  }
}

// Results of another manifest: they must not be mixed. `fields` are the paths
// that differ.
export class ManifestMismatch extends Error {
  constructor(message, fields) {
    super(message);
    this.name = 'ManifestMismatch';
    this.fields = fields;
  }
}
