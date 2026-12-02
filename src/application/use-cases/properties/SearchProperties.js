'use strict';

class SearchProperties {
  /**
   * @param {{
   *   properties: import('../../../domain/repositories').PropertyRepository
   * }} deps
   */
  constructor({ properties }) { this.properties = properties; }
  async execute({ page, ...filter }) { return this.properties.search(filter, page); }
}

module.exports = SearchProperties;
