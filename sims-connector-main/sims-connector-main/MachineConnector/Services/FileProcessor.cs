using MachineConnector.Machines;
using MachineConnector.Machines.FCT;

namespace MachineConnector.Services;

public class FileProcessor
{
    private readonly ICTProcessor _ict = new();
    private readonly FCTProcessor _fct;

    public FileProcessor(FctResultQueueStore fctResultQueue)
    {
        _fct = new FCTProcessor(fctResultQueue);
    }

    public void Initialize(string filePath, bool skipExisting)
    {
        var machineType = ConfigService.Settings.Machine.Type.ToUpperInvariant();
        if (machineType is "FCT" or "HIPORT")
        {
            var savedCursor = _fct.GetCursor(filePath);
            if (savedCursor is { } cursor)
            {
                _fct.Initialize(filePath, cursor.Offset, cursor.Buffer);
                return;
            }

            var initialOffset = skipExisting && File.Exists(filePath)
                ? new FileInfo(filePath).Length
                : 0;
            _fct.Initialize(filePath, initialOffset, "");
            _fct.PersistCursor(filePath);
        }
    }

    public bool IsInitialized(string filePath)
    {
        var machineType = ConfigService.Settings.Machine.Type.ToUpperInvariant();
        if (machineType is "FCT" or "HIPORT")
        {
            return _fct.IsInitialized(filePath);
        }

        return true;
    }
    public async Task Process(string filePath)
    {
        switch (ConfigService.Settings.Machine.Type.ToUpper())
        {
            case "ICT":
                await _ict.Process(filePath);
                break;

            case "FCT":
                await _fct.Process(filePath);
                break;

            case "HIPORT":
                await _fct.Process(filePath);
                break;

            default:
                throw new Exception("Unsupported Machine Type");
        }
    }
}
