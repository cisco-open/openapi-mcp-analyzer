// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

/**
 * OpenAPI Operation Extractor
 * Extracts detailed operation information from OpenAPI documents
 * Based on openapi-extract.js from oas_docs utilities
 */

import { StoredDocument } from './document-store.js';

export interface ExtractedOperation {
  path: string;
  method: string;
  operationId: string | null;
  summary: string | null;
  description: string | null;
  tags: string[];
  deprecated: boolean;
  has_parameters: boolean;
  parameter_count: number;
  has_request_body: boolean;
  response_codes: string[];
  response_count: number;
}

export interface ExtractionResult {
  extractor_version: string;
  openapi_version: string;
  extraction_timestamp: string;
  total_operations: number;
  operations: ExtractedOperation[];
}

export interface PaginatedExtractionResult extends ExtractionResult {
  page: number;
  page_size: number;
  total_pages: number;
  has_next_page: boolean;
  has_previous_page: boolean;
}

export class OpenAPIExtractor {
  private readonly VERSION = '1.0.0';
  private readonly defaultPageSize: number;

  constructor(defaultPageSize: number = 50) {
    this.defaultPageSize = defaultPageSize;
  }

  /**
   * Extract all operations from an OpenAPI document
   */
  extractOperations(doc: StoredDocument): ExtractionResult {
    const openApiDoc = doc.content;
    
    const extracted: ExtractionResult = {
      extractor_version: this.VERSION,
      openapi_version: openApiDoc.openapi || openApiDoc.swagger || 'unknown',
      extraction_timestamp: new Date().toISOString(),
      total_operations: 0,
      operations: []
    };

    if (!openApiDoc.paths) {
      return extracted;
    }

    const paths = openApiDoc.paths;
    const standardVerbs = new Set(['get', 'post', 'put', 'delete', 'patch', 'head', 'options', 'trace']);

    for (const [pathName, pathItem] of Object.entries(paths)) {
      if (!pathItem || typeof pathItem !== 'object') continue;

      // Get path-level parameters (applicable to all operations on this path)
      const pathLevelParams = Array.isArray((pathItem as any).parameters) ? (pathItem as any).parameters : [];

      // Iterate through HTTP methods
      for (const [verb, operation] of Object.entries(pathItem)) {
        const verbLower = verb.toLowerCase();
        if (!standardVerbs.has(verbLower) || !operation || typeof operation !== 'object') {
          continue;
        }

        const extractedOperation: ExtractedOperation = {
          path: pathName,
          method: verbLower.toUpperCase(),
          operationId: operation.operationId || null,
          summary: operation.summary || null,
          description: operation.description || null,
          tags: operation.tags || [],
          deprecated: operation.deprecated || false,
          has_parameters: false,
          parameter_count: 0,
          has_request_body: false,
          response_codes: [],
          response_count: 0
        };

        // Handle parameters
        if (operation.parameters && operation.parameters.length > 0) {
          extractedOperation.has_parameters = true;
          extractedOperation.parameter_count = operation.parameters.length;
        } else if (pathLevelParams.length > 0) {
          extractedOperation.has_parameters = true;
          extractedOperation.parameter_count = pathLevelParams.length;
        }

        // Check for request body (supports both OpenAPI 3.x and Swagger 2.0)
        let hasRequestBody = false;
        
        // OpenAPI 3.x: Check for requestBody field
        if (operation.requestBody) {
          hasRequestBody = true;
        }
        
        // Swagger 2.0: Check for body parameters
        if (!hasRequestBody && operation.parameters) {
          hasRequestBody = operation.parameters.some((param: any) => 
            param && typeof param === 'object' && param.in === 'body'
          );
        }
        
        // Also check path-level parameters for Swagger 2.0
        if (!hasRequestBody && pathLevelParams.length > 0) {
          hasRequestBody = pathLevelParams.some((param: any) => 
            param && typeof param === 'object' && param.in === 'body'
          );
        }
        
        extractedOperation.has_request_body = hasRequestBody;

        // Count response codes
        if (operation.responses) {
          extractedOperation.response_codes = Object.keys(operation.responses);
          extractedOperation.response_count = extractedOperation.response_codes.length;
        }

        extracted.operations.push(extractedOperation);
        extracted.total_operations++;
      }
    }

    // Sort operations by path and then by method for consistent output
    extracted.operations.sort((a, b) => {
      if (a.path === b.path) {
        return a.method.localeCompare(b.method);
      }
      return a.path.localeCompare(b.path);
    });

    return extracted;
  }

  /**
   * Extract operations with pagination support
   */
  extractOperationsPaginated(
    doc: StoredDocument,
    page: number = 1,
    pageSize: number = this.defaultPageSize
  ): PaginatedExtractionResult {
    // Get all operations first
    const fullResult = this.extractOperations(doc);
    
    // Calculate pagination
    const totalOperations = fullResult.total_operations;
    const totalPages = Math.ceil(totalOperations / pageSize);
    const startIndex = (page - 1) * pageSize;
    const endIndex = Math.min(startIndex + pageSize, totalOperations);
    
    // Validate page number
    if (page < 1 || page > totalPages) {
      throw new Error(`Invalid page number. Must be between 1 and ${totalPages}`);
    }
    
    // Slice the operations array for the requested page
    const paginatedOperations = fullResult.operations.slice(startIndex, endIndex);
    
    return {
      ...fullResult,
      operations: paginatedOperations,
      page,
      page_size: pageSize,
      total_pages: totalPages,
      has_next_page: page < totalPages,
      has_previous_page: page > 1
    };
  }

  /**
   * Extract operations filtered by specific criteria
   */
  extractOperationsFiltered(
    doc: StoredDocument,
    options: {
      method?: string;
      tag?: string;
      deprecated?: boolean;
      hasRequestBody?: boolean;
    } = {}
  ): ExtractionResult {
    const fullResult = this.extractOperations(doc);
    
    let filteredOperations = fullResult.operations;
    
    // Apply filters
    if (options.method) {
      const methodUpper = options.method.toUpperCase();
      filteredOperations = filteredOperations.filter(op => op.method === methodUpper);
    }
    
    if (options.tag) {
      filteredOperations = filteredOperations.filter(op => 
        op.tags.includes(options.tag!)
      );
    }
    
    if (options.deprecated !== undefined) {
      filteredOperations = filteredOperations.filter(op => 
        op.deprecated === options.deprecated
      );
    }
    
    if (options.hasRequestBody !== undefined) {
      filteredOperations = filteredOperations.filter(op => 
        op.has_request_body === options.hasRequestBody
      );
    }
    
    return {
      ...fullResult,
      operations: filteredOperations,
      total_operations: filteredOperations.length
    };
  }
}
