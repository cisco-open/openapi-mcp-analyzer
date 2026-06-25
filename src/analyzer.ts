// Copyright 2026 Cisco Systems, Inc. and its affiliates
//
// SPDX-License-Identifier: Apache-2.0

import { StoredDocument } from './document-store.js';

export interface OperationInfo {
  path: string;
  method: string;
  summary?: string;
  description?: string;
  operationId?: string;
  tags?: string[];
  parameters?: number;
  requestBody?: boolean;
  responses?: string[];
  deprecated?: boolean;
  security?: any[];
}

export interface SecuritySchemeInfo {
  name: string;
  type: string;
  scheme?: string;
  bearerFormat?: string;
  in?: string;
  description?: string;
}

export interface SchemaInfo {
  name: string;
  type: string;
  properties?: number;
  required?: string[];
  description?: string;
}

export class OpenAPIAnalyzer {
  analyzeOperations(doc: StoredDocument): OperationInfo[] {
    const description = doc.content;
    const operations: OperationInfo[] = [];

    const paths = description.paths || {};
    
    for (const [path, pathItem] of Object.entries(paths)) {
      const methods = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'trace'];
      
      for (const method of methods) {
        const operation = (pathItem as any)[method];
        if (!operation) continue;

        operations.push({
          path,
          method: method.toUpperCase(),
          summary: operation.summary,
          description: operation.description,
          operationId: operation.operationId,
          tags: operation.tags,
          parameters: (operation.parameters || []).length,
          requestBody: !!operation.requestBody,
          responses: Object.keys(operation.responses || {}),
          deprecated: operation.deprecated || false,
          security: operation.security,
        });
      }
    }

    return operations;
  }

  getSecuritySchemes(doc: StoredDocument): SecuritySchemeInfo[] {
    const description = doc.content;
    const schemes: SecuritySchemeInfo[] = [];

    const securitySchemes = description.components?.securitySchemes || 
                           description.securityDefinitions || {};

    for (const [name, scheme] of Object.entries(securitySchemes)) {
      const s = scheme as any;
      schemes.push({
        name,
        type: s.type,
        scheme: s.scheme,
        bearerFormat: s.bearerFormat,
        in: s.in,
        description: s.description,
      });
    }

    return schemes;
  }

  getSchemas(doc: StoredDocument): SchemaInfo[] {
    const description = doc.content;
    const schemas: SchemaInfo[] = [];

    const definitions = description.components?.schemas ||
                       description.definitions || {};

    for (const [name, schema] of Object.entries(definitions)) {
      const s = schema as any;
      schemas.push({
        name,
        type: s.type || 'object',
        properties: s.properties ? Object.keys(s.properties).length : 0,
        required: s.required,
        description: s.description,
      });
    }

    return schemas;
  }

  getDocumentInfo(doc: StoredDocument) {
    const description = doc.content;
    
    return {
      title: description.info?.title,
      version: description.info?.version,
      description: description.info?.description,
      openApiVersion: description.openapi || description.swagger,
      servers: description.servers?.map((s: any) => s.url) || [],
      baseUrl: description.basePath,
      host: description.host,
      schemes: description.schemes,
    };
  }

  searchOperations(doc: StoredDocument, query: string): OperationInfo[] {
    const operations = this.analyzeOperations(doc);
    const lowerQuery = query.toLowerCase();

    return operations.filter(op => 
      op.path.toLowerCase().includes(lowerQuery) ||
      op.summary?.toLowerCase().includes(lowerQuery) ||
      op.description?.toLowerCase().includes(lowerQuery) ||
      op.operationId?.toLowerCase().includes(lowerQuery) ||
      op.tags?.some(tag => tag.toLowerCase().includes(lowerQuery))
    );
  }

  validateBasicStructure(doc: StoredDocument): { valid: boolean; errors: string[] } {
    const description = doc.content;
    const errors: string[] = [];

    if (!description.openapi && !description.swagger) {
      errors.push('Missing OpenAPI/Swagger version');
    }

    if (!description.info) {
      errors.push('Missing info object');
    } else {
      if (!description.info.title) errors.push('Missing info.title');
      if (!description.info.version) errors.push('Missing info.version');
    }

    if (!description.paths || Object.keys(description.paths).length === 0) {
      errors.push('No paths defined');
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  getStatistics(doc: StoredDocument) {
    const description = doc.content;
    const operations = this.analyzeOperations(doc);

    return {
      totalOperations: operations.length,
      operationsByMethod: operations.reduce((acc, op) => {
        acc[op.method] = (acc[op.method] || 0) + 1;
        return acc;
      }, {} as Record<string, number>),
      totalSchemas: Object.keys(description.components?.schemas || description.definitions || {}).length,
      totalSecuritySchemes: Object.keys(description.components?.securitySchemes || description.securityDefinitions || {}).length,
      totalTags: new Set(operations.flatMap(op => op.tags || [])).size,
      deprecatedOperations: operations.filter(op => op.deprecated).length,
    };
  }
}
