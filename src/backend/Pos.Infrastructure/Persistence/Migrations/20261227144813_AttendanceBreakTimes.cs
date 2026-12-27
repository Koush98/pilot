using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pos.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AttendanceBreakTimes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<TimeOnly>(name: "BreakIn", table: "employee_attendances", type: "time without time zone", nullable: true);
            migrationBuilder.AddColumn<TimeOnly>(name: "BreakOut", table: "employee_attendances", type: "time without time zone", nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "BreakIn", table: "employee_attendances");
            migrationBuilder.DropColumn(name: "BreakOut", table: "employee_attendances");
        }
    }
}
