declare module "node:sqlite" {
  export class DatabaseSync {
    constructor(location: string);
    exec(sql: string): void;
    prepare(sql: string): {
      get(...values: string[]): unknown;
      run(...values: string[]): unknown;
    };
  }
}
