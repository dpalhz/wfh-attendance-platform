import type { OnApplicationShutdown, Provider } from "@nestjs/common";
import { createPool, type Pool, type PoolConnection } from "mysql2/promise";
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

    const portOverride = process.env.MYSQL_PORT;
    const port =
      portOverride === undefined
        ? config.positiveInteger("database", "port", 65535)
        : Number(portOverride);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("Invalid MYSQL_PORT");
    }

    this.connectionPool = createPool({
      host: process.env.MYSQL_HOST || config.required("database", "host"),
      port,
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

  async transaction<T>(
    work: (connection: PoolConnection) => Promise<T>,
  ): Promise<T> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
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
