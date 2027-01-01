import Implied.Composition
namespace ConstraintStudy
namespace Printing
open CT CT.T Contexts Composition
variable (w : World) (test : Test) (ρ : Sub)

def safe (t : T) := pass w test ρ (guards w t)

theorem parts (f a : T) : safe w test ρ (ap f a) ↔
    safe w test ρ f ∧ safe w test ρ a := both ..

theorem arguments (t : T) (h : safe w test ρ t) :
    ∀ a ∈ args t, safe w test ρ a := by
  induction t with
  | ap f a ih _ =>
    obtain ⟨l,r⟩ := (parts w test ρ f a).mp h
    simp only [args,List.mem_append,List.mem_singleton]
    rintro x (m|rfl)
    · exact ih l _ m
    · exact r
  | _ => simp [args]

theorem template (xs : List T) (h : ∀ t ∈ xs, safe w test ρ t) (s : Visible.Shape) :
    safe w test ρ (instantiate xs s) := by
  induction s with
  | atom => simp [safe,instantiate,pass,guards,atUse]
  | hole i =>
    simp only [instantiate]
    cases e : xs[i]? with
    | none => simp [safe,pass,guards,atUse]
    | some t => exact h t (List.mem_of_getElem? e)
  | app f a ih ik => exact (parts w test ρ _ _).mpr ⟨ih,ik⟩

theorem norm (t : T) (h : safe w test ρ t) : safe w test ρ (run w.fam v t) := by
  induction t with
  | con | v => exact h
  | ap f a ih ik =>
    obtain ⟨l,r⟩ := (parts w test ρ f a).mp h
    exact (parts w test ρ _ _).mpr ⟨ih l,ik r⟩
  | proj p s ih =>
    obtain ⟨l,r⟩ := (both w test ρ (guards w s) [(s,w.owner p)]).mp h
    have hs := ih l
    simp only [run,project]
    split
    · apply (both w test ρ _ _).mpr
      exact ⟨hs, by simpa [pass,atUse,normalizeOnce] using r⟩
    · exact template w test ρ _ (arguments w test ρ _ hs) _

theorem inPlan (t : T) (c : Nat) (h : safe w test ρ t) {s : T} {k : Nat}
    (m : Event.need s k ∈ plan w t c) : safe w test ρ s := by
  induction t generalizing c with
  | con a => simp only [plan] at m; split at m <;> simp at m
  | proj | v => simp [plan] at m; rw [m.1]; exact h
  | ap f a ih ik =>
    cases e : root f with
    | none => simp [plan,e] at m; rw [m.1]; exact h
    | some n =>
      obtain ⟨l,r⟩ := (parts w test ρ _ _).mp h
      simp only [plan,e,List.mem_append,List.mem_flatMap] at m
      rcases m with left|⟨z,_,right⟩
      · exact ih _ l left
      · exact ik z r right

theorem inGuards (t : T) (h : safe w test ρ t) :
    ∀ g ∈ guards w t, safe w test ρ g.1 := by
  induction t with
  | con | v => simp [guards]
  | ap f a ih ik =>
    obtain ⟨l,r⟩ := (parts w test ρ f a).mp h
    intro g m
    rcases List.mem_append.mp m with x|y
    · exact ih l _ x
    · exact ik r _ y
  | proj p s ih =>
    obtain ⟨l,_⟩ := (both w test ρ (guards w s) [(s,w.owner p)]).mp h
    intro g m
    rcases List.mem_append.mp m with x|y
    · exact ih l _ x
    · obtain rfl := List.mem_singleton.mp y
      exact l

-- Re-reading every residual as a written type re-introduces projection
-- prerequisites. For every successful source check these already hold.
theorem recheck (t : T) (c : Nat) (h : pass w test ρ (goals w t c))
    {s : T} {k : Nat} (m : Event.need s k ∈ atUse w v (goals w t c)) :
    safe w test ρ s ∧ root s = none := by
  have ht : safe w test ρ t := ((both w test ρ _ _).mp h).1
  obtain ⟨g,hg,hm⟩ := List.mem_flatMap.mp m
  have st : safe w test ρ g.1 := by
    rcases List.mem_append.mp hg with l|r
    · exact inGuards w test ρ t ht g l
    · obtain rfl := List.mem_singleton.mp r; exact ht
  exact ⟨inPlan w test ρ _ _ (norm w test ρ _ st) hm, narrow w _ _ hm⟩

-- Exact admissibility, including the guards on the emitted requirements.
-- Spelling and binding are assumed hygienic. Repetition is harmless for
-- this membership test. It never requests repeated execution of a member.
theorem roundTrip (t : T) (c : Nat) (ok : T → Nat → Bool) :
    (atUse w ρ (goals w t c)).all (permit ok) = true ↔
    (atUse w v (goals w t c)).all check = true ∧
    (atUse w ρ ((atUse w v (goals w t c)).flatMap pending)).all (permit ok) = true ∧
    ∀ s k, Event.need s k ∈ atUse w v (goals w t c) →
      root s = none ∧ (atUse w ρ (guards w s)).all (permit ok) = true := by
  have core := qualified w ρ (goals w t c) ok
  constructor
  · intro h
    obtain ⟨e,f⟩ := Bool.and_eq_true_iff.mp (core ▸ h)
    refine ⟨e,f,?_⟩
    intro s k m
    obtain ⟨g,r⟩ := recheck w (fun e => permit ok e = true) ρ t c (List.all_eq_true.mp h) m
    exact ⟨r,List.all_eq_true.mpr g⟩
  · rintro ⟨e,f,_⟩
    rw [core,e,f]; rfl
end Printing
end ConstraintStudy
