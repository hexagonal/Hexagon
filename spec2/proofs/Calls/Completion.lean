import Calls.Optimum
namespace CallStudy
namespace Completion
open Closure Friendly Optimum
variable {n : Nat} (p : Problem n) (stored : Fin n → Bool)
-- Numeric minimum is not automatically a least storage view.
def order (x y : Env (Fin n)) := ∀ i, view (stored i) (x i) (y i)
def decided (x : Env (Fin n)) := optimal p x ∧ ∀ y, optimal p y → order stored x y
def residual : Problem n := {p with l := seed p}
theorem remaining (h : bounded p) (a : accept p) (x : Env (Fin n)) :
    ok (residual p) x ↔ optimal p x := by
  constructor
  · rintro ⟨⟨l,f⟩,u⟩
    have m : ok p x := by
      refine ⟨⟨fun i => Nat.le_trans ?_ (l i),f⟩,u⟩
      change p.l i ≤ seed p i
      unfold seed; split <;> omega
    have b : below (best p) x := (minimum p.rs (seed p)).2 x ⟨l,f⟩
    refine ⟨m,?_⟩
    intro y z i s port
    have e := Nat.le_antisymm (above p h m i port) (b i)
    rw [e]; exact (sound p h a).2 y z i s port
  · intro m
    exact ⟨⟨fun i => Nat.le_trans ((minimum p.rs (seed p)).1.1 i)
      (leastCompletion p m i),m.1.1.2⟩,m.1.2⟩

def finish := accept p &&
  decide (∀ i, stored i = true → best p i = 2 → exactAt (residual p) i 3 = false)
theorem delivers (h : bounded p) (a : finish p stored) : decided p stored (best p) := by
  simp only [finish,Bool.and_eq_true,decide_eq_true_eq] at a
  refine ⟨sound p h a.1,?_⟩
  intro y m i
  refine ⟨leastCompletion p m i,?_⟩
  intro s e f
  have w := (witness (residual p) i 3).mpr ⟨y,(remaining p h a.1 y).mpr m,f⟩
  simp [a.2 i s e] at w
theorem only {x y : Env (Fin n)} (a : decided p stored x) (b : decided p stored y) : x = y :=
  funext fun i => Friendly.antisymm (a.2 y b.1 i) (b.2 x a.1 i)
theorem exactDecision (h : bounded p) : finish p stored = true ↔ ∃ y, decided p stored y := by
  refine ⟨fun a => ⟨_,delivers p stored h a⟩,?_⟩
  rintro ⟨y,m⟩
  have a := (complete p h).mpr ⟨y,m.1⟩
  have eq : y = best p := funext fun i => Nat.le_antisymm
    (m.2 _ (sound p h a) i).1 (leastCompletion p m.1 i)
  subst y
  simp only [finish,Bool.and_eq_true,decide_eq_true_eq]
  refine ⟨a,?_⟩
  intro i s e
  cases t : exactAt (residual p) i 3 with
  | false => rfl
  | true =>
    obtain ⟨x,u,f⟩ := (witness ..).mp t
    exact False.elim ((m.2 _ ((remaining p h a _).mp u) i).2 s e f)

-- Invariance even if the graph is rewritten, as long as the set of
-- legal assignments, the choice of ports and their policies are preserved.
theorem stable (q : Problem n) (same : ∀ x, ok p x ↔ ok q x)
    (ports : p.ports = q.ports) (x : Env (Fin n)) :
    decided p stored x ↔ decided q stored x := by
  simp only [decided,optimal,dominates,same,ports]
theorem invariant (q : Problem n) (same : ∀ x, ok p x ↔ ok q x)
    (ports : p.ports = q.ports) (h : bounded p) (k : bounded q) :
    finish p stored = finish q stored ∧ (finish p stored → best p = best q) := by
  have e : finish p stored = finish q stored := by
    apply Bool.eq_iff_iff.mpr
    simp only [exactDecision _ _ h,exactDecision _ _ k,stable p stored q same ports]
  exact ⟨e,fun a => only q stored ((stable p stored q same ports _).mp (delivers p stored h a))
    (delivers q stored k (e ▸ a))⟩
end Completion
end CallStudy
