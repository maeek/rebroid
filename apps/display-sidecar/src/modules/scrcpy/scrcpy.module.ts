import { Module } from "@nestjs/common";
import { DisplayAdbModule } from "../adb/display-adb.module";
import { ScrcpyControlRegistry } from "./scrcpy-control-registry";
import { ScrcpyDeviceDiagnostics } from "./scrcpy-device-diagnostics";
import { ScrcpyServerLauncher } from "./scrcpy-server-launcher";
import { ScrcpySocketConnector } from "./scrcpy-socket-connector";
import { ScrcpyService } from "./scrcpy.service";

@Module({
  imports: [DisplayAdbModule],
  providers: [
    ScrcpyServerLauncher,
    ScrcpySocketConnector,
    ScrcpyDeviceDiagnostics,
    ScrcpyControlRegistry,
    ScrcpyService,
  ],
  exports: [ScrcpyService],
})
export class ScrcpyModule {}
