using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pos.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class TrackCompletedAttendanceBreaks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CompletedBreakSeconds",
                table: "employee_attendances",
                type: "integer",
                nullable: false,
                defaultValue: 0);
            // Older versions only retained the latest break pair. Preserve the
            // duration that is still available; erased earlier breaks cannot be reconstructed.
            migrationBuilder.Sql("""
                UPDATE employee_attendances
                SET "CompletedBreakSeconds" = GREATEST(0, FLOOR(EXTRACT(EPOCH FROM ("BreakOut" - "BreakIn"))))::integer
                WHERE "BreakIn" IS NOT NULL AND "BreakOut" IS NOT NULL;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CompletedBreakSeconds",
                table: "employee_attendances");
        }
    }
}
