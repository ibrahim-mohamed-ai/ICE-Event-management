import { IsNotEmpty, IsString, MaxLength } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

export class ImportDriveAssetDto {
  @ApiProperty({
    description: "Public Google Drive file sharing URL",
    example: "https://drive.google.com/file/d/1A2B3C4D5E6F7G8H9I0J/view?usp=sharing",
  })
  @IsString()
  @IsNotEmpty({ message: "Google Drive URL is required." })
  @MaxLength(500, { message: "URL is too long." })
  url: string;
}
