// @ts-check
// The request-time error classes. Callers rely on `instanceof`, so each has one definition here.

export class RuntimeCorpusLimitError extends Error {
  /** @param {number} pages @param {number} limit */
  constructor(pages, limit) {
    super(
      `astro-aeo: request-time corpus contains ${pages} pages, exceeding corpus.runtime.maxPages (${limit}).`,
    );
    this.name = 'RuntimeCorpusLimitError';
    this.pages = pages;
    this.limit = limit;
  }
}

export class RuntimeCorpusCollectionError extends Error {
  constructor() {
    super('astro-aeo: runtime corpus collection is incomplete.');
    this.name = 'RuntimeCorpusCollectionError';
  }
}

export class RuntimeCorpusPlanError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(`astro-aeo: ${message}`);
    this.name = 'RuntimeCorpusPlanError';
  }
}

export class RuntimeSchemaCorpusError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(`astro-aeo: ${message}`);
    this.name = 'RuntimeSchemaCorpusError';
  }
}

export class RuntimePageLifecycleError extends Error {
  /** @param {string} stage */
  constructor(stage) {
    super(`astro-aeo: a runtime page plugin isolated ${stage}.`);
    this.name = 'RuntimePageLifecycleError';
  }
}
