import type { OnApplicationShutdown, Provider } from "@nestjs/common";
import { createPool, type Pool } from "mysql2/promise";
import { loadConfig } from "./config";

export class MysqlDatabase implements OnApplicationShutdown {
  private connectionPool?: Pool;

  constructor(private readonly compiledDirectory: string) {}

  get pool(): Pool {
    if (this.connectionPool) {
      return this.connectionPool;
    }

    const config = loadConfig(this.compiledDirectory);
    const passwordEnv = config.required("database", "password_env");
    const password = process.env[passwordEnv];
    if (!password) {
      throw new Error(
        `Missing database password environment variable ${passwordEnv}`,
      );
    }

    this.connectionPool = createPool({
      host: config.required("database", "host"),
      port: config.positiveInteger("database", "port", 65535),
      database: config.required("database", "name"),
      user: config.required("database", "user"),
      password,
      timezone: "Z",
      dateStrings: true,
    });

    return this.connectionPool;
  }

  async onApplicationShutdown() {
    await this.connectionPool?.end();
  }
}

export function provideMysqlDatabase(
  compiledDirectory: string,
): Provider<MysqlDatabase> {
  return {
    provide: MysqlDatabase,
    useFactory: () => new MysqlDatabase(compiledDirectory),
  };
}
