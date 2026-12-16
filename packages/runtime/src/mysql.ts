import type { OnApplicationShutdown, Provider } from "@nestjs/common";
import {
  createPool,
  type FieldPacket,
  type Pool,
  type PoolConnection,
  type QueryResult,
} from "mysql2/promise";
import { loadConfig } from "./config";
import { throwIfRequestCancelled } from "./request-cancellation";

type SqlValues = Parameters<PoolConnection["execute"]>[1];

export interface MysqlExecutor {
  execute<T extends QueryResult>(
    sql: string,
    values?: SqlValues,
  ): Promise<[T, FieldPacket[]]>;
}

async function execute<T extends QueryResult>(
  connection: MysqlExecutor,
  sql: string,
  values?: SqlValues,
) {
  throwIfRequestCancelled();
  const result = await connection.execute<T>(sql, values);
  throwIfRequestCancelled();
  return result;
}

export class MysqlDatabase implements OnApplicationShutdown, MysqlExecutor {
  private connectionPool?: Pool;

  constructor(private readonly compiledDirectory: string) {}

  private get pool(): Pool {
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

  async execute<T extends QueryResult>(sql: string, values?: SqlValues) {
    throwIfRequestCancelled();
    const connection = await this.pool.getConnection();
    try {
      return await execute<T>(connection, sql, values);
    } finally {
      connection.release();
    }
  }

  async transaction<T>(
    work: (connection: MysqlExecutor) => Promise<T>,
  ): Promise<T> {
    throwIfRequestCancelled();
    const connection = await this.pool.getConnection();
    try {
      throwIfRequestCancelled();
      await connection.beginTransaction();
      try {
        throwIfRequestCancelled();
        const result = await work({
          execute: (sql, values) => execute(connection, sql, values),
        });
        throwIfRequestCancelled();
        await connection.commit();
        return result;
      } catch (error) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          connection.destroy();
          throw rollbackError;
        }
        throw error;
      }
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
