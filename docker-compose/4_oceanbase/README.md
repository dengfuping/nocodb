# NocoDB with OceanBase Docker Compose Configuration

This directory contains Docker Compose configuration for running NocoDB with OceanBase database.

## Features

- ✅ Full environment variable support
- ✅ Flexible volume configuration
- ✅ Service profiles for selective startup
- ✅ Health checks for reliable startup
- ✅ Network isolation
- ✅ Log rotation configuration

## Quick Start

1. **Create environment variable file** (optional, defaults will be used if not provided):

   ```bash
   cp .env.example .env
   # Edit .env file to set custom values
   ```

2. **Start all services**:

   ```bash
   docker compose up -d
   ```

3. **Access NocoDB**:
   - Web interface: http://localhost:8080
   - OceanBase: localhost:2881

## Environment Variables

### Volume Configuration

- `VOLUME_PREFIX`: Base directory for data persistence (default: `~/.nocodb/volumes`)

### OceanBase Configuration

- `OB_IMAGE`: OceanBase Docker image (default: `docker.1ms.run/oceanbase/oceanbase-ce:4.5.0.0-100000012025112711`)
- `EXPOSE_OB_PORT`: Exposed OceanBase port (default: `2881`)
- `OB_CLUSTER_NAME`: Cluster name (default: `nocodb-cluster`)
- `OB_TENANT_NAME`: Tenant name (default: `nocodb`)
- `OB_SYS_PASSWORD`: System tenant password (default: empty string)
- `OB_TENANT_PASSWORD`: Tenant password (default: empty string)
- `OB_DOCKER_MEMORY_LIMIT`: Container memory limit (default: `6G`)
- `OB_MEMORY_LIMIT`: OceanBase memory limit (default: `8G`, recommended at least 8G to avoid out-of-memory issues during migration)
- `OB_SYSTEM_MEMORY`: System memory (default: `1G`)
- `OB_DATAFILE_SIZE`: Data file size (default: `10G`)
- `OB_LOG_DISK_SIZE`: Log disk size (default: `10G`)
- `OB_SERVER_IP`: OceanBase server IP (default: `127.0.0.1`, fixed to localhost to avoid IP changes after container restart)

### Database Connection Configuration

- `DB_HOST`: Database host (default: `oceanbase`)
- `DB_PORT`: Database port (default: `2881`)
- `DB_USER`: Database user - **Note: For OceanBase, if username contains @ (e.g., root@nocodb), you need to URL encode it as %40 in DB_USER env var** (default: `root%40nocodb`)
  - Example: `root@nocodb` → `root%40nocodb`
- `DB_PASSWORD`: Database password (default: empty string)
- `DB_NAME`: Database name (default: `nocodb`)

### NocoDB Configuration

- `NOCODB_IMAGE`: NocoDB Docker image (default: `harbor.oceanbase-dev.com/nocodb/nocodb:latest`)
- `EXPOSE_NOCODB_PORT`: Exposed NocoDB port (default: `8080`)
- `NC_AUTH_JWT_SECRET`: JWT secret (auto-generated if not set)
- `NC_JWT_EXPIRES_IN`: JWT expiration time (default: `10h`)
- `NC_ADMIN_EMAIL`: Initial admin email for setup
- `NC_ADMIN_PASSWORD`: Initial admin password for setup
- `NC_PUBLIC_URL`: Public URL for sharing
- `NC_LICENSE_KEY`: Enterprise edition license key (optional)
- `NC_REDIS_URL`: Redis connection URL (optional)
- `NC_REDIS_JOB_URL`: Redis job queue URL (optional)
- `TIMEZONE`: Timezone (default: `Asia/Shanghai`)

## Starting Services

### Default: Start All Services

Running the following command will start all services (oceanbase, nocodb):

```bash
docker compose up -d
```

### Selective Service Startup

If you need to start services selectively, you can use service names:

```bash
# Start only OceanBase
docker compose up -d oceanbase

# Start all services (default behavior)
docker compose up -d
```

### Service Description

- **oceanbase**: OceanBase database service
- **nocodb**: NocoDB application service
  - NocoDB will automatically create the database (if it doesn't exist) and sync table structure on startup
  - Ensure the database user has `CREATE DATABASE` permission

## Volume Management

Data is persisted in `${VOLUME_PREFIX}/oceanbase/` and `${VOLUME_PREFIX}/nocodb/` directories.

To change the location:

```bash
export VOLUME_PREFIX=/path/to/your/data
docker compose up -d
```

## Health Checks

- **OceanBase**: Uses `obclient` command to verify the database is actually accessible (not just port check)
  - Check interval: 10 seconds
  - Max retries: 30 times
  - Start period: 30 seconds
  - Timeout: 10 seconds
- **NocoDB**: Checks `/api/v1/health` endpoint
  - Check interval: 30 seconds
  - Max retries: 5 times
  - Start period: 40 seconds
  - Timeout: 10 seconds

## Logging

Both services are configured with log rotation:

- Max log file size: 10MB
- Max log files: 3
- Log driver: json-file

## Troubleshooting

### Port Conflicts

If ports are already in use, modify `EXPOSE_OB_PORT` or `EXPOSE_NOCODB_PORT` in the `.env` file.

### Database Connection Issues

1. Ensure OceanBase is healthy: `docker compose ps`
2. Check logs: `docker compose logs oceanbase`
3. Verify the connection string format in the `NC_DB` environment variable

### Permission Issues

Ensure volume directories have appropriate permissions:

```bash
mkdir -p ~/.nocodb/volumes/{oceanbase/{data,conf},nocodb/data}
chmod -R 755 ~/.nocodb/volumes
```

### Database Initialization Issues

If NocoDB cannot create the database on startup, you can manually check:

```bash
# View NocoDB logs
docker compose logs nocodb

# Manually create database (if needed)
docker compose exec oceanbase obclient -h127.0.0.1 -P2881 -uroot@${OB_TENANT_NAME:-nocodb} -p${OB_TENANT_PASSWORD:-} -e "CREATE DATABASE IF NOT EXISTS nocodb;"

# Ensure database user has permission to create databases
docker compose exec oceanbase obclient -h127.0.0.1 -P2881 -uroot@${OB_TENANT_NAME:-nocodb} -p${OB_TENANT_PASSWORD:-} -e "GRANT CREATE ON *.* TO 'root'@'%';"
```

### Migration Lock Issues

If you encounter `Migration table is already locked` error, it's usually because a previous migration failed and the lock was not released. To unlock:

```bash
# Connect to database and unlock migration table
docker compose exec oceanbase obclient -h127.0.0.1 -P2881 -uroot@${OB_TENANT_NAME:-nocodb} -p${OB_TENANT_PASSWORD:-} -D${DB_NAME:-nocodb} -e "UPDATE xc_knex_migrations_lock SET is_locked = 0 WHERE index = 1;"
# Or if using v2 migration table
docker compose exec oceanbase obclient -h127.0.0.1 -P2881 -uroot@${OB_TENANT_NAME:-nocodb} -p${OB_TENANT_PASSWORD:-} -D${DB_NAME:-nocodb} -e "UPDATE xc_knex_migrationsv2_lock SET is_locked = 0 WHERE index = 1;"
```

### Out of Memory Issues

If you encounter `Over tenant memory limits` error, you need to increase OceanBase tenant memory limit:

```bash
# Method 1: Set via environment variable (requires container restart)
export OB_MEMORY_LIMIT=8G
docker compose down
docker compose up -d

# Method 2: Set in .env file
echo "OB_MEMORY_LIMIT=8G" >> .env
docker compose down
docker compose up -d
```

**Note**: After increasing memory limit, you may need to correspondingly increase `OB_DOCKER_MEMORY_LIMIT` (container memory limit) and `OB_DATAFILE_SIZE` (data file size).

## Usage Examples

### Custom Configuration

Create a `.env` file:

```bash
VOLUME_PREFIX=/data/nocodb
DB_PASSWORD=my_secure_password
OB_TENANT_NAME=production
NC_ADMIN_EMAIL=admin@example.com
NC_ADMIN_PASSWORD=admin123
```

### Multi-Instance Deployment

Run multiple instances using `COMPOSE_PROJECT_NAME`:

```bash
COMPOSE_PROJECT_NAME=nocodb1 docker compose up -d
COMPOSE_PROJECT_NAME=nocodb2 docker compose up -d
```

### Project Name Configuration

Default project name is `nocodb`, container and network names follow the format:

- Containers: `nocodb-oceanbase`, `nocodb-nocodb`
- Network: `nocodb-network`

You can customize the project name by setting the `COMPOSE_PROJECT_NAME` environment variable:

```bash
# Use custom project name
COMPOSE_PROJECT_NAME=myproject docker compose up -d
# Container names will be: myproject-oceanbase, myproject-nocodb
# Network name will be: myproject-network
```
