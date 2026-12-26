import Matching.Lookup.Patterns
import Matching.Lookup.Cases
namespace Limits
open Visible Shape Lookup OpenMatch Cases

-- Local evidence or an imported dictionary is never a source of
-- type equations. This restriction is strictly stronger than existence
-- of a solution of the final requirements.
def claim : Requests := [(hole 0,fun t => t = orderT)]
theorem evidenceCannotChoose :
    (∃ s, models false [] [bare (hole 0)] s ∧ sat s claim) ∧
    ¬ passes [] [bare (hole 0)] := by
  exact ⟨⟨fun _ => orderT, (uniqueOwner _).mpr rfl,by simp [claim,sat,act]⟩,unknown⟩

-- Two delayed matches could each give the other its missing type. That
-- is not a starting point, even when a completed assignment exists.
def cycle := [outer,⟨hole 1,only 30 ready⟩]
theorem circular : (∃ s, models false [] cycle s) ∧ ¬ passes [] cycle := by
  constructor
  · refine ⟨fun i => if i = 0 then atom 50 else orderT,?_⟩
    simp [models,cycle,outer,only,ready,tag,orderT,met,head,readAt,act,solves]
  · rw [criterion]
    intro h
    have p : models true [] cycle hole := by
      simp [models,cycle,outer,met,readAt,head,act,solves]
    have e := (h.2 hole p).2 outer List.mem_cons_self
    simp [met,outer,readAt,act,head] at e

#guard !verdict [] cycle
#guard verdict ready cycle
#guard verdict (tag (hole 1)) cycle.reverse

-- One independently chosen import and a hidden home competitor can
-- implement the same signature with observably different answers.
def generic : Bool → Bool := fun _ => false
def localView : Bool → Bool := id
def choose (f : Bool → Bool) (v : Bool) := if f v then 1 else 0
theorem collision : choose generic true ≠ choose localView true := by decide

-- The finite abstraction has a single uninspected position. Wildcards
-- cover all its inhabitants. No valuation supplied by an opaque literal
-- test is guaranteed to succeed. For a conservative gap check, consider
-- a valuation in which every opaque test answers false.
open Check
def blind : Row := ⟨fun _ => false,false⟩
def guardOnly : Row := ⟨anyValue,true⟩
def fallback : Row := ⟨anyValue,false⟩
def subject := Form.leaf (hole 0)
theorem openFallback (xs : List Row) :
    covered [] [] subject (xs ++ [fallback]) := by
  rw [coverage]
  refine ⟨(noGate _).mpr ⟨hole,trivial⟩,?_⟩
  intro u _
  rw [exhaustive,gap_iff]
  simp [covers,fallback,anyValue]

theorem noTotalGuess (xs : List Row)
    (unsure : ∀ r ∈ xs, r = blind ∨ r = guardOnly) :
    ¬ covered [] [] subject xs := by
  rw [coverage]
  intro h
  have a := h.2 hole (by simp [models,solves])
  rw [exhaustive,gap_iff] at a
  have x : Value (admitted hole) subject := ⟨(),rfl⟩
  obtain ⟨r,m,v⟩ := List.any_eq_true.mp (a x rfl)
  rcases unsure r m with rfl|rfl <;> contradiction

theorem noHeadForZero :
    LiteralTyping.accepts true .whole .nat ∧
    LiteralTyping.accepts true .whole .int ∧
    LiteralTyping.accepts true .whole (.custom true true false) ∧
    ¬ LiteralTyping.accepts true .whole .float := by decide

-- The same type requirements can accompany different first-match results.
def select (a b n : Nat) := if n % 7 = a % 7 then a else if n % 7 = b % 7 then b else 0
theorem ordered : select 1 8 1 = 1 ∧ select 8 1 1 = 8 := by decide
end Limits
