import Foundations.Exports
namespace RecStudy
open ExportCheck

-- A finite system for an entire group. Numbers identify requirements
-- scoped by entry point, parameter and operation, plus failure flags.
-- A gate models a use of a parameterised worker: only demand the
-- argument's evidence if the worker needs that parameter.
inductive Need where
  | done
  | want (k : Nat)
  | both (x y : Need)
  | gate (k : Nat) (body : Need)
open Need

def satisfies (p : Nat → Prop) : Need → Prop
  | done => True
  | want k => p k
  | both x y => satisfies p x ∧ satisfies p y
  | gate k b => p k → satisfies p b

def rules (pre : List Nat) : Need → List Rule
  | done => []
  | want k => [(pre,k)]
  | both x y => rules pre x ++ rules pre y
  | gate k b => rules (k::pre) b

theorem compileCorrect (p : Nat → Prop) (t : Need) (pre : List Nat) :
    closed p (rules pre t) ↔ ((∀ i ∈ pre, p i) → satisfies p t) := by
  induction t generalizing pre with
  | done => simp [closed,rules,satisfies]
  | want k => simp [closed,rules,satisfies]
  | both x y ih jh =>
    have union (a b : List Rule) : closed p (a ++ b) ↔ closed p a ∧ closed p b := by
      simp only [closed,List.mem_append,or_imp,forall_and]
    rw [rules,union,ih,jh,satisfies]; exact ⟨fun h r => ⟨h.1 r,h.2 r⟩,
      fun h => ⟨fun r => (h r).1,fun r => (h r).2⟩⟩
  | gate k t ih =>
    rw [rules,ih,satisfies]
    simp only [List.forall_mem_cons]
    exact ⟨fun f a b => f ⟨b,a⟩,fun f h => f h.2 h.1⟩

def infer (t : Need) := close [] (rules [] t)
def used (t : Need) (i : Nat) := i ∈ infer t

theorem sound (t : Need) : satisfies (used t) t := by
  apply (compileCorrect _ t []).mp (closure [] (rules [] t)).2.1
  simp
theorem minimal (t : Need) (p : Nat → Prop) (h : satisfies p t) :
    ∀ i, used t i → p i := by
  exact (closure [] (rules [] t)).2.2 p (by simp)
    ((compileCorrect p t []).mpr (fun _ => h))
theorem exactNeed (t : Need) (i : Nat) :
    used t i ↔ ∀ p, satisfies p t → p i :=
  ⟨fun e p h => minimal t p h i e,fun h => h _ (sound t)⟩
theorem independent (a b : Need) (h : ∀ p, satisfies p a ↔ satisfies p b) :
    used a = used b := by
  funext i; apply propext; simp only [exactNeed,h]
theorem reorder (a b : Need) : used (both a b) = used (both b a) := by
  apply independent; intro p; simp [satisfies,and_comm]

-- A requested parameter can be supported by a compound/abstract
-- requirement. A missing instance at an unavoidable leaf has no model.
theorem feasible (t : Need) (can : Nat → Prop) :
    (∃ p, satisfies p t ∧ ∀ i, p i → can i) ↔ ∀ i, used t i → can i := by
  constructor
  · rintro ⟨p,h,ok⟩ i hi; exact ok i (minimal t p h i hi)
  · intro ok; exact ⟨_,sound t,ok⟩

-- Left(a) = Stop | Go(Right(a)), Right(a) = Value(a) | Back(Left(a))
def mutualUse := both (gate 1 (want 0)) (both (want 1) (gate 0 (want 1)))
-- Turn(a,b) = Here(a) | Flip(Turn(b,a))
def swapUse := both (want 0) (both (gate 0 (want 1)) (gate 1 (want 0)))
-- Mark(a) = Clear | Pass(Mark(a))
def phantomUse := gate 0 (want 0)
-- Nest(a) = Item(a) | Deeper(Nest((a,a)))
def growingUse := both (want 0) (gate 0 (both (want 0) (want 0)))
-- An external missing-instance flag is reached only on demand.
def blocked (b : Need) := both b (gate 0 (want 2))
theorem idle : ∀ i, ¬ used phantomUse i := by
  intro i h; exact minimal phantomUse (fun _ => False) (fun f => f) i h
theorem swapped (i : Nat) : used swapUse i ↔ i = 0 ∨ i = 1 := by
  constructor
  · apply minimal swapUse (fun n => n = 0 ∨ n = 1)
    simp [swapUse,satisfies]
  · have h := sound swapUse
    change used swapUse 0 ∧ (used swapUse 0 → used swapUse 1) ∧ _ at h
    rintro (rfl|rfl); exact h.1; exact h.2.1 h.1
theorem growsOnce : used growingUse = used (want 0) := by
  apply independent; intro p; simp [growingUse,satisfies]
#guard 0 ∈ infer mutualUse
#guard 1 ∈ infer mutualUse
#guard 2 ∉ infer (blocked phantomUse)
#guard 2 ∈ infer (blocked swapUse)
#guard 1 ∈ infer (both (want 0) (gate 0 (gate 0 (want 1))))
#guard 1 ∉ infer (both (want 0) (gate 0 (gate 2 (want 1))))
end RecStudy
