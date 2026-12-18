export interface paths {
  "/pets/{petId}": {
    parameters: {
      query?: never;
      header?: {
        /**
         * @description Trace id
         *     second line
         */
        trace?: string;
      };
      path: {
        petId: string;
      };
      cookie?: never;
    };
    /**
     * Get a pet
     * @deprecated
     * @description Returns a single pet.
     */
    get: operations["pets.get"];
    /** Replace a pet */
    put: {
      parameters: {
        query?: never;
        header?: {
          /**
           * @description Trace id
           *     second line
           */
          trace?: string;
        };
        path: {
          petId: string;
        };
        cookie?: never;
      };
      /** @description New pet values */
      requestBody: {
        content: {
          "application/json": {
            /**
             * Name
             * @example Rex
             * @example {
             *       "nested": true
             *     }
             */
            name: string;
            /** @default Buddy */
            nickname?: string;
            /** @description Kind of pet */
            kind?: components["schemas"]["Kind"];
          };
        };
      };
      responses: {
        /** @description Replaced */
        204: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
      };
    };
    post?: never;
    delete: operations["pets.delete"];
    options?: never;
    head?: never;
    patch: operations["pets.patch"];
    trace?: never;
  };
  "/legacy": components["pathItems"]["Legacy"];
}
export interface webhooks {
  petCreated: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["hooks.petCreated"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
}
export interface components {
  schemas: {
    /**
     * @description Pet kind *\/ escaped
     * @enum {string}
     */
    Kind: "dog" | "cat" | null;
    Pet: {
      200?: string;
      /** Format: uuid */
      readonly id: string;
      name: string;
      age?: number | null;
      /** @default 1.5 */
      score: number;
      tags?: string[];
      grid?: number[][];
      point?: [number, number];
      metadata?: {
        [key: string]: string;
      };
      extras?: {
        [key: string]: unknown;
      };
      labels?: {
        primary?: string;
      } & {
        [key: string]: number;
      };
      /** @constant */
      status?: "active";
      /** @constant */
      flags?: {
        a: 1;
        b: [true, null];
      };
      empty?: Record<string, never>;
      anything?: unknown;
      never?: never;
      always?: unknown;
      choice?: string | number;
      mixed?:
        | components["schemas"]["Kind"]
        | {
            custom?: string;
          };
      either?: string | null;
      combined?:
        | {
            a?: string;
          }
        | unknown
        | {
            b?: number;
          };
      typed?: (number | null) | string;
      "\u00FCnicode key"?: string;
      "01"?: string;
      /**
       * Summary line
       * @deprecated
       */
      "x-1"?: string;
    };
    Owner: {
      id?: string;
      email?: string;
    };
    PetWithOwner: components["schemas"]["Pet"] &
      WithRequired<components["schemas"]["Owner"], "email"> & {
        owner: components["schemas"]["Owner"];
      };
    Defs: {
      node?: components["schemas"]["Defs"]["$defs"]["Node"];
      $defs: {
        Node: {
          value?: string;
        };
      };
    };
  };
  responses: {
    /** @description Not found */
    NotFound: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": {
          message?: string;
        };
      };
    };
  };
  parameters: {
    /** @description Locale */
    Locale: "en" | "tr";
  };
  requestBodies: {
    Reason: {
      content: {
        "application/json": {
          /** @default none */
          reason?: string;
        };
      };
    };
  };
  headers: {
    /** @description Expiry */
    Expires: string;
  };
  pathItems: {
    Legacy: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      get: operations["legacy.get"];
      put?: never;
      post?: never;
      delete?: never;
      options?: never;
      head?: never;
      patch?: never;
      trace?: never;
    };
  };
}
export type $defs = Record<string, never>;
export interface operations {
  "pets.get": {
    parameters: {
      query?: {
        include?: ("owner" | "tags")[];
        limit?: number;
        /** @description Locale */
        locale?: components["parameters"]["Locale"];
      };
      header: {
        trace: string;
      };
      path: {
        petId: string;
      };
      cookie?: {
        session?: string;
      };
    };
    requestBody?: never;
    responses: {
      /** @description The pet */
      200: {
        headers: {
          /** @description Remaining calls */
          "X-Rate-Limit": number;
          "X-Expires": components["headers"]["Expires"];
          "X-Blob"?: {
            "text/plain": string;
          };
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PetWithOwner"];
          "text/plain": string;
        };
      };
      /** @description No content */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      404: components["responses"]["NotFound"];
      /** @description Anything else */
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": unknown;
        };
      };
    };
  };
  "pets.delete": {
    parameters: {
      query?: never;
      header?: {
        /**
         * @description Trace id
         *     second line
         */
        trace?: string;
      };
      path: {
        petId: string;
      };
      cookie?: never;
    };
    requestBody: components["requestBodies"]["Reason"];
    responses: never;
  };
  "pets.patch": {
    parameters: {
      query?: never;
      header?: {
        /**
         * @description Trace id
         *     second line
         */
        trace?: string;
      };
      path: {
        petId: string;
      };
      cookie?: never;
    };
    requestBody?: {
      content: {
        "*/*"?: never;
      };
    };
    responses: {
      /** @description ok */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
    };
  };
  "hooks.petCreated": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: {
      content: {
        "application/json": components["schemas"]["Pet"];
      };
    };
    responses: {
      /** @description Received */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
    };
  };
  "legacy.get": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Legacy */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
    };
  };
}
type WithRequired<T, K extends keyof T> = T & {
  [P in K]-?: T[P];
};
