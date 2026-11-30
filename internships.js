const express = require("express");
const router = express.Router();
const db = require("./db");

router.post("/internships", async (req, res) => {
  try {
    const posting = req.body;

    if (!posting.role || !posting.company) {
      return res.status(400).json({
        success: false,
        message: "Role and company are required"
      });
    }

    // Safely parse skills (handles both string and array inputs)
    const rawSkills = posting.skills || posting.skills_required || posting.skillsRequired || [];
    const skillsString = Array.isArray(rawSkills) ? rawSkills.join(",") : rawSkills;

    const rawSkillsLearn = posting.skills_learn || posting.skillsLearn || [];
    const skillsLearnString = Array.isArray(rawSkillsLearn) ? rawSkillsLearn.join(",") : rawSkillsLearn;

    // Handle snake_case or camelCase keys
    const earliestStart = posting.earliest_start || posting.earliestStart || null;
    const hrEmail = posting.hr_email || posting.hrEmail || null;

    await db.query(
      `INSERT INTO internships
       (company, role, location, hours, duration, pay,
        skills, skills_learn, earliest_start, description, hr_email)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        posting.company,
        posting.role,
        posting.location || null,
        posting.hours || null,
        posting.duration || null,
        posting.pay || null,
        skillsString,
        skillsLearnString,
        earliestStart,
        posting.description || null,
        hrEmail
      ]
    );

    res.json({ success: true });
  } catch (err) {
    console.error("Error inserting internship:", err);
    res.status(500).json({
      success: false,
      message: "Database error"
    });
  }
});

router.get("/internships", async (req, res) => {
  try {
    const rows = await db.query("SELECT * FROM internships WHERE active = 1");
    const data = rows.map(r => ({
      id: r.id,
      company: r.company,
      role: r.role,
      location: r.location,
      hours: r.hours,
      duration: r.duration,
      pay: r.pay,
      skillsRequired: r.skills ? r.skills.split(",") : [],
      skillsLearn: r.skills_learn ? r.skills_learn.split(",") : [],
      earliestStart: r.earliest_start,
      hrEmail: r.hr_email,
      createdAt: r.created_at
    }));
    res.json({ success: true, data });
  } catch (err) {
    console.error("Error fetching internships:", err);
    res.status(500).json({ success: false, message: "Database error" });
  }
});

module.exports = router;