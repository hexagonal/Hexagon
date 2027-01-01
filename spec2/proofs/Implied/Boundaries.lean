import Implied.Layers
namespace ConstraintStudy
namespace Boundaries
open Recipe Ty Fixed Examples Layers

-- One initial answer variable for a source-level projection occurrence.
-- First compute the ordinary MGU x = Box(t), leaving t = Item(Box(t)).
theorem preview (s : Env) :
    holds table s [(x,op y),(y,item x)] ↔ s 0 = op (s 1) := by
  constructor
  · intro h
    exact h _ (List.mem_cons_self ..)
  · intro h p hp
    simp only [List.mem_cons,List.not_mem_nil,or_false] at hp
    rcases hp with rfl|rfl
    · exact h
    · change s 1 = project table 0 (s 0)
      rw [h]; rfl

theorem share (d : Table) (s : Env) (a b u : Ty) :
    holds d s [(a,u),(b,u)] ↔ holds d s [(a,b),(b,u)] := by
  simp [holds]; grind

theorem noninjective :
    op int ≠ fixedInt int ∧ project table 0 (op int) = project table 0 (fixedInt int) :=
  ⟨by decide,rfl⟩

theorem annotate (s : Env) :
    holds table s problem ↔ holds table s ((x,op int)::problem) := by
  constructor
  · intro h p hp
    rcases List.mem_cons.mp hp with rfl|k
    · exact ((forced s).mp h).1
    · exact h _ k
  · exact fun h p hp => h p (List.mem_cons_of_mem _ hp)

-- With a fixed x the first equality phase substitutes it. The link to y
-- now normalises to a rigid equality. Verify the residual is empty.
#guard inspect ((x,op int)::problem) == (op int,fixedInt int,[])
#guard inspect ((x,op int)::other) == (op int,fixedInt int,[])
#guard (layers table (map table (put 0 (op int)) problem) 1).rest == []
#guard (layers table (map table (put 0 (op int)) other) 1).rest == []

-- A different, hypothetical evaluator for nested right-hand sides.
-- Out(Seed) = Flat(Seed), Out(Flat(c)) = Out(Out(c)).
inductive Object where
  | seed | flat (c : Object)
open Object
inductive Eval : Object → Object → Prop where
  | seedRule : Eval seed (flat seed)
  | flatRule {c mid result} : Eval c mid → Eval mid result → Eval (flat c) result

theorem cycle {c r : Object} (h : Eval c r) : c ≠ flat seed := by
  induction h with
  | seedRule => intro e; contradiction
  | flatRule h _ _ ih =>
    intro e
    cases e
    cases h
    exact ih rfl

theorem noAnswer (r : Object) : ¬ Eval (flat seed) r := fun h => cycle h rfl

-- At a use site, evaluating a fixed finite nest is ordinary composition.
theorem query (d : Table) (s : Env) (p q : Nat) (owner : Ty) :
    run d s (project d p (project d q owner)) =
    project d p (project d q (run d s owner)) := by rw [commute,commute]

-- An eliminated name cannot return through substitutions and reduction.
theorem away (d : Table) (s : Env) (t : Ty) (i : Nat)
    (off : ∀ j ∈ vars t, i ∉ vars (s j)) : i ∉ vars (run d s t) := by
  induction t with
  | v k => exact off k (by simp [vars])
  | atom => simp [run,vars]
  | node _ _ _ ih jh =>
    simp only [run,vars,List.mem_append,not_or]
    exact ⟨ih (fun j h => off j (List.mem_append_left _ h)),
      jh (fun j h => off j (List.mem_append_right _ h))⟩
  | ask p t ih => exact fun h => ih off (fewer d (run d s t) p h)

theorem gone (d : Table) (ps : Eqs) (i : Nat) (t z : Ty)
    (h : ready ps i = some t) : i ∉ vars (run d (wave ps) z) := by
  apply away
  intro j _
  unfold wave
  cases k : ready ps j with
  | some u => exact independent ps j i u t k h
  | none =>
    have ne : i ≠ j := by intro e; subst j; rw [h] at k; contradiction
    simpa [vars] using ne
end Boundaries
end ConstraintStudy
