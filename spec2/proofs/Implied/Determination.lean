import Implied.ContextsExamples
namespace ConstraintStudy
namespace Determination
open CT CT.T Contexts ContextCases

def names : T → List Nat
  | v i => [i]
  | con _ => []
  | ap f a => names f ++ names a
  | proj _ t => names t
-- On normalized input, recover names only through injective applications.
def visible : T → List Nat
  | v i => [i]
  | con _ | proj .. => []
  | ap f a => visible f ++ visible a

def agree (ρ σ : Sub) (xs : List Nat) := ∀ i ∈ xs, ρ i = σ i
theorem injectivePart (d : DB) {ρ σ : Sub} (t : T) (e : run d ρ t = run d σ t) :
    agree ρ σ (visible t) := by
  induction t with
  | v i => simpa [agree,visible,run] using e
  | con | proj => simp [visible,agree]
  | ap f a ih ik =>
    intro i hi
    rcases List.mem_append.mp hi with l|r
    · exact ih (ap.inj e).1 i l
    · exact ik (ap.inj e).2 i r

theorem determines (d : DB) {ρ σ : Sub} (t : T) (e : agree ρ σ (names t)) :
    run d ρ t = run d σ t := by
  induction t with
  | v i => exact e i (by simp [names])
  | con => rfl
  | ap f a ih ik =>
    simp only [run,ih (fun i h => e i (List.mem_append_left _ h)),
      ik (fun i h => e i (List.mem_append_right _ h))]
  | proj p t ih => simp only [run,ih e]

theorem sameContext (db : World) (gs : Goals) {ρ σ : Sub}
    (h : ∀ g ∈ gs, agree ρ σ (names g.1)) : atUse db ρ gs = atUse db σ gs := by
  induction gs with
  | nil => rfl
  | cons g gs ih =>
    have he := determines db.fam g.1 (h g (by simp))
    have ht := ih (fun g m => h g (List.mem_cons_of_mem _ m))
    simp only [atUse,List.flatMap_cons,he] at ht ⊢
    rw [ht]

-- A face encodes the complete set of arguments and the result by a
-- free product. Remainders remain governed by the established rules.
def covers (outer : List Nat) (face : T) (gs : Goals) :=
  ∀ g ∈ gs, ∀ i ∈ names g.1, i ∈ outer ++ visible face

theorem authority (db : World) (outer : List Nat) (face : T) (gs : Goals)
    (ok : covers outer face gs) (ρ σ : Sub) (fixed : agree ρ σ outer)
    (e : run db.fam ρ face = run db.fam σ face) :
    atUse db ρ gs = atUse db σ gs := by
  apply sameContext
  intro g m i hi
  rcases List.mem_append.mp (ok g m i hi) with l|r
  · exact fixed i l
  · exact injectivePart db.fam face e i r

-- A projected value can conceal different evidence for its owner.
theorem hidden :
    run w.fam (fun _ => con 1) (item (v 0)) =
      run w.fam (fun _ => vec (con 4)) (item (v 0)) ∧
    atUse w (fun _ => con 1) [(v 0,1)] ≠
      atUse w (fun _ => vec (con 4)) [(v 0,1)] := by
  exact ⟨rfl, by decide⟩

-- Adding a new non-injective projection syntax does not make a name
-- recoverable by itself.
theorem pairSource : visible (ap (v 0) (v 1)) = [0,1] ∧
    visible (item (ap (v 0) (v 1))) = [] := ⟨rfl,rfl⟩
end Determination
end ConstraintStudy
