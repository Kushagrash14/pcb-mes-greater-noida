namespace MachineConnector.Models;

public class FctResultQueueItem
{
    public int Id { get; set; }
    public string ResultKey { get; set; } = "";
    public MachineResult Result { get; set; } = new();
    public int RetryCount { get; set; }
}
