using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MachineConnector.Models;
using Microsoft.Data.Sqlite;

namespace MachineConnector.Services;

public sealed class FctResultQueueStore
{
    private readonly string _connectionString = $"Data Source={DatabaseInitializer.DatabasePath}";

    private SqliteConnection CreateConnection()
    {
        var connection = new SqliteConnection(_connectionString);
        connection.Open();
        return connection;
    }

    public static string GetResultKey(MachineResult result)
    {
        var json = JsonSerializer.Serialize(result);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(json)));
    }

    public (long Offset, string Buffer)? GetCursor(string filePath)
    {
        using var connection = CreateConnection();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT byte_offset, buffer_text FROM fct_file_cursors WHERE file_path = $path";
        command.Parameters.AddWithValue("$path", filePath);

        using var reader = command.ExecuteReader();
        return reader.Read()
            ? (reader.GetInt64(0), reader.GetString(1))
            : null;
    }

    // Queue rows and the file cursor advance in one SQLite transaction. A
    // restart therefore either replays the bytes or finds every result queued.
    public void PersistBatch(
        string filePath,
        long byteOffset,
        string buffer,
        IReadOnlyCollection<MachineResult> results)
    {
        using var connection = CreateConnection();
        using var transaction = connection.BeginTransaction();

        foreach (var result in results)
        {
            using var command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText =
                "INSERT OR IGNORE INTO fct_result_queue (result_key, payload, status, created_at) " +
                "VALUES ($key, $payload, 'PENDING', $created)";
            command.Parameters.AddWithValue("$key", GetResultKey(result));
            command.Parameters.AddWithValue("$payload", JsonSerializer.Serialize(result));
            command.Parameters.AddWithValue("$created", DateTime.UtcNow.ToString("O"));
            command.ExecuteNonQuery();
        }

        using (var cursor = connection.CreateCommand())
        {
            cursor.Transaction = transaction;
            cursor.CommandText =
                "INSERT INTO fct_file_cursors (file_path, byte_offset, buffer_text, updated_at) " +
                "VALUES ($path, $offset, $buffer, $updated) " +
                "ON CONFLICT(file_path) DO UPDATE SET " +
                "byte_offset = excluded.byte_offset, buffer_text = excluded.buffer_text, updated_at = excluded.updated_at";
            cursor.Parameters.AddWithValue("$path", filePath);
            cursor.Parameters.AddWithValue("$offset", byteOffset);
            cursor.Parameters.AddWithValue("$buffer", buffer);
            cursor.Parameters.AddWithValue("$updated", DateTime.UtcNow.ToString("O"));
            cursor.ExecuteNonQuery();
        }

        transaction.Commit();
    }

    public List<FctResultQueueItem> GetEligible(int limit, int maxRetryCount)
    {
        var items = new List<FctResultQueueItem>();
        using var connection = CreateConnection();
        using var command = connection.CreateCommand();
        command.CommandText =
            "SELECT id, result_key, payload, retry_count FROM fct_result_queue " +
            "WHERE status IN ('PENDING', 'FAILED') AND retry_count < $maxRetries " +
            "ORDER BY retry_count, created_at LIMIT $limit";
        command.Parameters.AddWithValue("$maxRetries", maxRetryCount);
        command.Parameters.AddWithValue("$limit", limit);

        using var reader = command.ExecuteReader();
        while (reader.Read())
        {
            var result = JsonSerializer.Deserialize<MachineResult>(reader.GetString(2));
            if (result is null) continue;

            items.Add(new FctResultQueueItem
            {
                Id = reader.GetInt32(0),
                ResultKey = reader.GetString(1),
                Result = result,
                RetryCount = reader.GetInt32(3),
            });
        }

        return items;
    }

    public void ResetAbandonedClaims()
    {
        using var connection = CreateConnection();
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE fct_result_queue SET status = 'PENDING' WHERE status = 'PROCESSING'";
        command.ExecuteNonQuery();
    }

    public bool TryClaim(int id, int maxRetryCount)
    {
        using var connection = CreateConnection();
        using var command = connection.CreateCommand();
        command.CommandText =
            "UPDATE fct_result_queue SET status = 'PROCESSING' " +
            "WHERE id = $id AND status IN ('PENDING', 'FAILED') AND retry_count < $maxRetries";
        command.Parameters.AddWithValue("$id", id);
        command.Parameters.AddWithValue("$maxRetries", maxRetryCount);
        return command.ExecuteNonQuery() == 1;
    }

    public bool TryClaim(MachineResult result, int maxRetryCount)
    {
        using var connection = CreateConnection();
        using var command = connection.CreateCommand();
        command.CommandText =
            "UPDATE fct_result_queue SET status = 'PROCESSING' " +
            "WHERE result_key = $key AND status IN ('PENDING', 'FAILED') AND retry_count < $maxRetries";
        command.Parameters.AddWithValue("$key", GetResultKey(result));
        command.Parameters.AddWithValue("$maxRetries", maxRetryCount);
        return command.ExecuteNonQuery() == 1;
    }

    public void MarkUploaded(string resultKey)
    {
        using var connection = CreateConnection();
        using var command = connection.CreateCommand();
        command.CommandText =
            "UPDATE fct_result_queue SET status = 'UPLOADED', uploaded_at = $uploaded, last_error = NULL " +
            "WHERE result_key = $key";
        command.Parameters.AddWithValue("$uploaded", DateTime.UtcNow.ToString("O"));
        command.Parameters.AddWithValue("$key", resultKey);
        command.ExecuteNonQuery();
    }

    public void MarkFailed(string resultKey, string error)
    {
        using var connection = CreateConnection();
        using var command = connection.CreateCommand();
        command.CommandText =
            "UPDATE fct_result_queue SET status = 'FAILED', retry_count = retry_count + 1, last_error = $error " +
            "WHERE result_key = $key";
        command.Parameters.AddWithValue("$error", error.Length > 1000 ? error[..1000] : error);
        command.Parameters.AddWithValue("$key", resultKey);
        command.ExecuteNonQuery();
    }
}
